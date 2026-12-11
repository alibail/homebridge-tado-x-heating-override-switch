
'use strict';

const { TadoXClient } = require('./lib/tado-client');

const PLUGIN_NAME = 'homebridge-tado-x-heating-override-switch';
const ACCESSORY_UUID_NAMESPACE = 'homebridge-tado-x-heating-override-switch';
const PLATFORM_NAME = 'TadoXMaster';

const MIN_POLL_SECONDS = 900;
const MAX_POLL_SECONDS = 86400;
const STARTUP_RETRY_SECONDS = [30, 60, 120, 300];

module.exports = (api) => {
  api.registerPlatform(PLUGIN_NAME, PLATFORM_NAME, TadoXMasterPlatform);
};

class TadoXMasterPlatform {
  constructor(log, config, api) {
    this.log = log;
    this.config = config || {};
    this.api = api;

    this.accessories = [];
    this.managedAccessories = new Map();

    this.masterOn = true;
    this.roomStates = new Map();
    this.stopped = false;

    this.Service = api.hap.Service;
    this.Characteristic = api.hap.Characteristic;

    this.client = new TadoXClient({
      storagePath: api.user.storagePath(),
      log,
      homeId: this.config.homeId,
    });

    const configuredInterval =
      Number(this.config.pollInterval) || MIN_POLL_SECONDS;

    this.pollInterval =
      Math.min(MAX_POLL_SECONDS,
        Math.max(MIN_POLL_SECONDS, configuredInterval)) * 1000;

    this.name = this.config.name || 'Master Heating Control';
    this.mode = this.config.controlMode === 'rooms' ? 'rooms' : 'fullHouse';

    this.api.on('didFinishLaunching', () => this.start());
    this.api.on('shutdown', () => this.stop());
  }

  configureAccessory(accessory) {
    const key = accessory.context?.tadoXAccessoryKey;

    if (typeof key === 'string' && key.startsWith('room:')) {
      const cachedName = String(accessory.displayName || '');
      const prefix = `${this.name} `;

      // Remove our prefix if it was already applied on an earlier restart.
      const label = cachedName.startsWith(prefix)
        ? cachedName.slice(prefix.length)
        : cachedName;

      const displayName = `${this.name} ${label}`;

      // Keep the original room label so future restarts are unambiguous.
      accessory.context.tadoXRoomName = label;
      accessory.displayName = displayName;

      const informationService =
        accessory.getService(this.Service.AccessoryInformation);

      if (informationService) {
        informationService.setCharacteristic(
          this.Characteristic.Name,
          displayName
        );
      }

      const switchService = accessory.getService(this.Service.Switch);

      if (switchService) {
        switchService.setCharacteristic(
          this.Characteristic.Name,
          displayName
        );
      }
    }

    this.accessories.push(accessory);
  }

  async start() {
    let attempt = 0;

    while (!this.stopped) {
      try {
        await this.client.initialise();

        if (this.stopped) return;

        await this.publishAccessories();
        this.scheduleRefresh();

        this.log.info(
          `Tado X ${this.mode === 'rooms' ? 'room controls' : 'master switch'} ready for home ${this.client.homeId}.`
        );

        return;
      } catch (err) {
        this.log.error(`Tado X initialisation failed: ${err.message}`);

        if (!this.isTransientStartupError(err)) {
          this.log.error(
            'No switch was published. Correct the issue and restart Homebridge.'
          );
          return;
        }

        const waitSeconds =
          STARTUP_RETRY_SECONDS[
            Math.min(attempt, STARTUP_RETRY_SECONDS.length - 1)
          ];

        attempt += 1;

        this.log.warn(
          `Tado is temporarily unavailable. Retrying initialisation in ${waitSeconds} seconds (attempt ${attempt}).`
        );

        await delay(waitSeconds * 1000);
      }
    }
  }

  isTransientStartupError(error) {
    return error.status === 429
      || error.status >= 500
      || /network request failed|request timed out|fetch failed|ENETUNREACH|ECONN|EAI_AGAIN/i.test(
        error.message || ''
      );
  }

  async publishAccessories() {
    const rooms = await this.client.getRooms();

    if (!rooms.length) {
      throw new Error(
        'Tado returned no rooms; refusing to publish heating controls.'
      );
    }

    const desired = new Map();

    const master = this.getOrCreateAccessory('master', this.name);
    this.setupSwitch(master, 'master', this.name);
    desired.set(master.UUID, master);

    if (this.mode === 'rooms') {
      for (const room of rooms) {
        const roomId = String(room.id);
        const label = String(room.name || `Room ${roomId}`);

        // No separator: use spaces only.
        const displayName = `${this.name} ${label}`;

        const accessory = this.getOrCreateAccessory(
          `room:${roomId}`,
          displayName
        );

        this.setupSwitch(accessory, roomId, displayName);
        desired.set(accessory.UUID, accessory);
      }
    }

    const stale = this.accessories.filter(
      (accessory) =>
        accessory.context?.tadoXAccessoryKey
        && !desired.has(accessory.UUID)
    );

    if (stale.length) {
      this.api.unregisterPlatformAccessories(
        PLUGIN_NAME,
        PLATFORM_NAME,
        stale
      );
    }

    const toRegister = [...desired.values()].filter(
      (accessory) => !this.accessories.includes(accessory)
    );

    const toUpdate = [...desired.values()].filter(
      (accessory) => this.accessories.includes(accessory)
    );

    if (toRegister.length) {
      this.api.registerPlatformAccessories(
        PLUGIN_NAME,
        PLATFORM_NAME,
        toRegister
      );
    }

    if (toUpdate.length) {
      this.api.updatePlatformAccessories(
        PLUGIN_NAME,
        PLATFORM_NAME,
        toUpdate
      );
    }

    this.managedAccessories = desired;

    await this.refreshState();
  }

  getOrCreateAccessory(key, displayName) {
    // Preserve the existing whole-house UUID.
    const uuidSeed = key === 'master'
      ? `${ACCESSORY_UUID_NAMESPACE}:${this.client.homeId}`
      : `${ACCESSORY_UUID_NAMESPACE}:${this.client.homeId}:${key}`;

    const uuid = this.api.hap.uuid.generate(uuidSeed);

    let accessory = this.accessories.find(
      (item) => item.UUID === uuid
    );

    if (!accessory) {
      accessory = new this.api.platformAccessory(displayName, uuid);
      accessory.category = this.api.hap.Categories.SWITCH;
      accessory.context = {};
    }

    accessory.context = accessory.context || {};
    accessory.context.tadoXAccessoryKey = key;

    return accessory;
  }

  setupSwitch(accessory, targetId, displayName) {
    // Update the accessory's displayed name.
    accessory.displayName = displayName;

    // Update the cached Accessory Information name.
    const informationService =
      accessory.getService(this.Service.AccessoryInformation);

    if (informationService) {
      informationService.setCharacteristic(
        this.Characteristic.Name,
        displayName
      );
    }

    // Get or create the Switch service.
    const service =
      accessory.getService(this.Service.Switch)
      || accessory.addService(this.Service.Switch, displayName);

    // Explicitly update the cached Switch service name.
    service.setCharacteristic(
      this.Characteristic.Name,
      displayName
    );

    service.getCharacteristic(this.Characteristic.On)
      .onGet(() =>
        targetId === 'master'
          ? this.masterOn
          : this.roomStates.get(targetId) ?? true
      )
      .onSet((value) =>
        targetId === 'master'
          ? this.setMasterHeatingEnabled(Boolean(value))
          : this.setRoomHeatingEnabled(targetId, Boolean(value))
      );

    accessory.context.tadoXAccessoryKey =
      targetId === 'master' ? 'master' : `room:${targetId}`;

    this.managedAccessories.set(accessory.UUID, accessory);
  }

  async setMasterHeatingEnabled(enabled) {
    if (!this.client.ready) {
      throw new Error('Tado connection is not ready.');
    }

    this.log.info(
      enabled
        ? 'Resuming all Tado heating schedules…'
        : 'Turning OFF heating in all Tado rooms…'
    );

    try {
      if (enabled) {
        await this.client.resumeAllSchedules();
      } else {
        await this.client.turnOffAllRooms();
      }

      await this.refreshState();
    } catch (err) {
      this.log.error(`Tado master command failed: ${err.message}`);
      await this.refreshState().catch(() => {});
      throw err;
    }
  }

  async setRoomHeatingEnabled(roomId, enabled) {
    if (!this.client.ready) {
      throw new Error('Tado connection is not ready.');
    }

    const room = (await this.client.getRooms()).find(
      (item) => String(item.id) === String(roomId)
    );

    if (!room) {
      throw new Error(`Tado room ${roomId} no longer exists.`);
    }

    this.log.info(
      `${enabled ? 'Resuming schedule for' : 'Turning OFF'} Tado room ${room.name || roomId}…`
    );

    try {
      if (enabled) {
        await this.client.resumeRoomSchedule(roomId);
      } else {
        await this.client.turnOffRoom(roomId);
      }

      await this.refreshState();
    } catch (err) {
      this.log.error(
        `Tado room command failed for ${room.name || roomId}: ${err.message}`
      );

      await this.refreshState().catch(() => {});
      throw err;
    }
  }

  async refreshState() {
    const rooms = await this.client.getRooms();

    if (!rooms.length) {
      throw new Error(
        'Tado returned no rooms; refusing to infer the heating state.'
      );
    }

    this.roomStates = new Map(
      rooms.map((room) => [
        String(room.id),
        !isPersistentlyOff(room),
      ])
    );

    const allPersistentlyOff =
      [...this.roomStates.values()].every((enabled) => !enabled);

    this.masterOn = !allPersistentlyOff;

    for (const [uuid, accessory] of this.managedAccessories) {
      const key = accessory.context?.tadoXAccessoryKey;

      const enabled = key === 'master'
        ? this.masterOn
        : this.roomStates.get(
            String(key).replace(/^room:/, '')
          ) ?? true;

      const service = accessory.getService(this.Service.Switch);

      if (service) {
        service.updateCharacteristic(
          this.Characteristic.On,
          enabled
        );
      }
    }
  }

  scheduleRefresh() {
    if (this.stopped) return;
    this.timer = setTimeout(async () => {
      try {
        await this.refreshState();
      } catch (error) {
        this.log.warn(`State refresh failed: ${error.message}`);
      } finally { this.scheduleRefresh(); }
    }, this.pollInterval);
  }

  stop() {
    this.stopped = true;

    if (this.timer) {
      clearTimeout(this.timer);
    }

    this.client.stop();
  }
}

function isPersistentlyOff(room) {
  const termination =
    room.manualControlTermination
    || room.manual_control_termination;

  return String(room.setting?.power || '').toUpperCase() === 'OFF'
    && String(termination?.type || '').toUpperCase() === 'MANUAL';
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports.isPersistentlyOff = isPersistentlyOff;
module.exports.TadoXMasterPlatform = TadoXMasterPlatform;
module.exports.MIN_POLL_SECONDS = MIN_POLL_SECONDS;
module.exports.MAX_POLL_SECONDS = MAX_POLL_SECONDS;
