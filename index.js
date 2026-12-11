'use strict';

const { TadoXClient } = require('./lib/tado-client');
const PLUGIN_NAME = 'homebridge-tado-x-heating-override-switch';
const ACCESSORY_UUID_NAMESPACE = 'homebridge-tado-x-heating-override-switch';
const PLATFORM_NAME = 'TadoXMaster';

module.exports = (api) => {
  api.registerPlatform(PLUGIN_NAME, PLATFORM_NAME, TadoXMasterPlatform);
};

class TadoXMasterPlatform {
  constructor(log, config, api) {
    this.log = log;
    this.config = config || {};
    this.api = api;
    this.accessories = [];
    this.stopped = false;
    this.Service = api.hap.Service;
    this.Characteristic = api.hap.Characteristic;
    this.client = new TadoXClient({
      storagePath: api.user.storagePath(),
      log,
      homeId: this.config.homeId,
    });
    this.pollInterval = Math.max(900, Number(this.config.pollInterval) || 900) * 1000;
    this.name = this.config.name || 'Tado X Master Heating';
    this.api.on('didFinishLaunching', () => this.start().catch((err) => this.log.error(`Startup failed: ${err.message}`)));
    this.api.on('shutdown', () => this.stop());
  }

  configureAccessory(accessory) {
    this.accessories.push(accessory);
  }

  async start() {
    try {
      await this.client.initialise();
      if (this.stopped) return;
      const uuid = this.api.hap.uuid.generate(`${ACCESSORY_UUID_NAMESPACE}:${this.client.homeId}`);
      let accessory = this.accessories.find((item) => item.UUID === uuid);
      if (!accessory) {
        accessory = new this.api.platformAccessory(this.name, uuid);
        accessory.category = this.api.hap.Categories.SWITCH;
      }
      this.accessory = accessory;
      this.setupSwitch(accessory);
      // Read the real Tado state before publishing the accessory to HomeKit.
      await this.refreshState();
      if (this.accessories.includes(accessory)) {
        this.api.updatePlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
      } else {
        this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
      }
      this.scheduleRefresh();
      this.log.info(`Tado X master switch ready for home ${this.client.homeId}.`);
    } catch (err) {
      this.log.error(`Tado X initialisation failed: ${err.message}`);
      this.log.error('No switch was published because the real Tado state could not be confirmed. Correct the issue and restart Homebridge.');
      }
  }

  setupSwitch(accessory) {
    accessory.displayName = this.name;
    const service = accessory.getService(this.Service.Switch) || accessory.addService(this.Service.Switch, this.name);
    service.getCharacteristic(this.Characteristic.On)
      .onGet(() => this.currentOn)
      .onSet((value) => this.setHeatingEnabled(Boolean(value)));
    this.switchService = service;
    this.currentOn = true; // Safe startup presentation; replaced by live state after first successful poll.
    accessory.context = accessory.context || {};
  }

  async setHeatingEnabled(enabled) {
    if (!this.client.ready) throw new Error('Tado connection is not ready.');
    this.log.info(enabled ? 'Resuming all Tado heating schedules…' : 'Turning OFF heating in all Tado rooms…');
    try {
      if (enabled) await this.client.resumeAllSchedules();
      else await this.client.turnOffAllRooms();
      this.currentOn = enabled;
      this.switchService.updateCharacteristic(this.Characteristic.On, enabled);
      this.log.info(enabled ? 'Tado schedules resumed.' : 'All Tado rooms set to OFF with a persistent manual override.');
    } catch (err) {
      this.log.error(`Tado command failed: ${err.message}`);
      // Do not leave HomeKit showing a state that the cloud rejected.
      await this.refreshState().catch(() => {});
      throw err;
    }
  }

  async refreshState() {
    const state = await this.client.getMasterState();
    this.currentOn = state.heatingEnabled;
    this.switchService.updateCharacteristic(this.Characteristic.On, this.currentOn);
    if (state.mixed) this.log.debug('Tado rooms are in a mixed/manual state; master switch is shown ON unless every room is persistently OFF.');
  }

  scheduleRefresh() {
    if (this.stopped) return;
    this.timer = setTimeout(async () => {
      try {
        await this.refreshState();
      } catch (error) {
        this.log.warn(`State refresh failed: ${error.message}`);
      } finally {
        this.scheduleRefresh();
      }
    }, this.pollInterval);
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.client.stop();
  }
}
