'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const CLIENT_ID = '1bb50063-6b0c-4d11-bd99-387f4a91cc46';
const AUTH_BASE = 'https://login.tado.com/oauth2';
const CLASSIC_BASE = 'https://my.tado.com/api/v2';
const HOPS_BASE = 'https://hops.tado.com';
const REQUEST_TIMEOUT_MS = 15000;

class TadoXClient {
  constructor({ storagePath, log, homeId }) {
    this.storagePath = storagePath;
    this.log = log;
    this.configuredHomeId = homeId ? String(homeId) : undefined;
    this.homeId = this.configuredHomeId;
    this.tokenFile = path.join(storagePath, 'tado-x-master-tokens.json');
    this.tokens = null;
    this.ready = false;
    this.stopped = false;
    this.refreshInFlight = null;
  }

  async initialise() {
    await fs.mkdir(this.storagePath, { recursive: true });
    await this.loadTokens();
    if (!this.tokens?.refresh_token) await this.deviceAuthorise();
    await this.ensureAccessToken();
    if (!this.homeId) await this.discoverHome();
    // A successful read confirms both authentication and the selected Tado X home.
    await this.getRooms();
    this.ready = true;
  }

  async loadTokens() {
    try {
      this.tokens = JSON.parse(await fs.readFile(this.tokenFile, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') this.log.warn(`Could not read saved Tado credentials; authorisation will be requested again: ${err.message}`);
      this.tokens = null;
    }
  }

  async saveTokens() {
    const tmp = `${this.tokenFile}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(this.tokens, null, 2), { mode: 0o600 });
    await fs.rename(tmp, this.tokenFile);
  }

  async deviceAuthorise() {
    this.log.info('Starting Tado device authorisation…');
    const data = await this.request(`${AUTH_BASE}/device_authorize?client_id=${CLIENT_ID}&scope=offline_access`, { method: 'POST' }, false);
    if (!data.device_code || !data.user_code) throw new Error('Tado did not return a device authorisation code.');
    this.log.info(`Open ${data.verification_uri_complete || data.verification_uri} and enter code ${data.user_code} to authorise Homebridge.`);
    let pollSeconds = Math.max(5, Number(data.interval) || 5);
    const expiresAt = Date.now() + (Number(data.expires_in) || 300) * 1000;
    while (!this.stopped && Date.now() < expiresAt) {
      await delay(pollSeconds * 1000);
      const url = new URL(`${AUTH_BASE}/token`);
      url.searchParams.set('client_id', CLIENT_ID);
      url.searchParams.set('device_code', data.device_code);
      url.searchParams.set('grant_type', 'urn:ietf:params:oauth:grant-type:device_code');
      try {
        this.tokens = await this.request(url.toString(), { method: 'POST' }, false);
        if (this.tokens.refresh_token) {
          this.tokens.expires_at = Date.now() + (Number(this.tokens.expires_in) || 600) * 1000;
          await this.saveTokens();
          this.log.info('Tado authorisation successful; credentials saved securely in Homebridge storage.');
          return;
        }
      } catch (err) {
        if (err.oauthError === 'authorization_pending') continue;
        if (err.oauthError === 'slow_down') { pollSeconds += 5; continue; }
        throw err;
      }
    }
    throw new Error('Tado device authorisation expired or was cancelled. Restart Homebridge to try again.');
  }

  async ensureAccessToken() {
    if (this.tokens?.access_token && Date.now() < (this.tokens.expires_at || 0) - 30000) return this.tokens.access_token;
    if (this.refreshInFlight) return this.refreshInFlight;
    this.refreshInFlight = (async () => {
      if (!this.tokens?.refresh_token) throw new Error('No Tado refresh token is available.');
      const url = new URL(`${AUTH_BASE}/token`);
      url.searchParams.set('client_id', CLIENT_ID);
      url.searchParams.set('grant_type', 'refresh_token');
      url.searchParams.set('refresh_token', this.tokens.refresh_token);
      const refreshed = await this.request(url.toString(), { method: 'POST' }, false);
      this.tokens = { ...this.tokens, ...refreshed, expires_at: Date.now() + (Number(refreshed.expires_in) || 600) * 1000 };
      await this.saveTokens(); // Tado rotates refresh tokens: persist each new token immediately.
      return this.tokens.access_token;
    })();
    try { return await this.refreshInFlight; } finally { this.refreshInFlight = null; }
  }

  async discoverHome() {
    const data = await this.apiRequest(`${CLASSIC_BASE}/me`);
    const homes = data.homes || data.home || [];
    const first = Array.isArray(homes) ? homes[0] : homes;
    const id = first?.id || data.homeId;
    if (!id) throw new Error('Could not discover a Tado home ID. Set homeId explicitly in the plugin configuration.');
    this.homeId = String(id);
    if (Array.isArray(homes) && homes.length > 1) this.log.warn(`Found ${homes.length} Tado homes; using the first (${this.homeId}). Set homeId in config to select another.`);
  }

  async getRooms() {
    const rooms = await this.apiRequest(`${HOPS_BASE}/homes/${encodeURIComponent(this.homeId)}/rooms?ngsw-bypass=true`);
    if (!Array.isArray(rooms)) throw new Error('Unexpected response when reading Tado rooms.');
    return rooms;
  }

  async getMasterState() {
    const rooms = await this.getRooms();
    if (!rooms.length) throw new Error('Tado returned no rooms; refusing to infer the heating state.');
    const allPersistentlyOff = rooms.every((room) => {
      const termination = room.manualControlTermination || room.manual_control_termination;
      return String(room.setting?.power || '').toUpperCase() === 'OFF'
        && String(termination?.type || '').toUpperCase() === 'MANUAL';
    });
    const anyManual = rooms.some((room) => Boolean(room.manualControlTermination || room.manual_control_termination));
    return { heatingEnabled: !allPersistentlyOff, mixed: anyManual && !allPersistentlyOff, roomCount: rooms.length };
  }

  async turnOffAllRooms() {
    const rooms = await this.getRooms();
    if (!rooms.length) throw new Error('No Tado rooms were found; no changes were made.');
    const failures = [];
    for (const room of rooms) {
      try { await this.turnOffRoom(room.id); }
      catch { failures.push(room.name || room.id); }
    }
    if (failures.length) {
      throw new Error(`Could not turn off every room. Failed: ${failures.join(', ')}. Check Tado state before retrying.`);
    }
  }

  async turnOffRoom(roomId) {
    await this.apiRequest(
      `${HOPS_BASE}/homes/${encodeURIComponent(this.homeId)}/rooms/${encodeURIComponent(roomId)}/manualControl?ngsw-bypass=true`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          setting: { power: 'OFF', isBoost: false, temperature: null },
          termination: { type: 'MANUAL' },
        }),
      },
    );
  }

  async resumeRoomSchedule(roomId) {
    await this.apiRequest(
      `${HOPS_BASE}/homes/${encodeURIComponent(this.homeId)}/rooms/${encodeURIComponent(roomId)}/resumeSchedule?ngsw-bypass=true`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
    );
  }

  async resumeAllSchedules() {
    await this.apiRequest(`${HOPS_BASE}/homes/${encodeURIComponent(this.homeId)}/quickActions/resumeSchedule?ngsw-bypass=true`, { method: 'POST' });
  }

  async apiRequest(url, options = {}) {
    const token = await this.ensureAccessToken();
    return this.request(url, {
      ...options,
      headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` },
    }, true);
  }

  async request(url, options = {}, parseJson = true) {
    let response;
    try {
      response = await fetch(url, {
        ...options,
        headers: { Accept: 'application/json', ...(options.headers || {}) },
        signal: options.signal || AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      if (error.name === 'TimeoutError' || error.name === 'AbortError') {
        throw new Error(`Tado request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds.`);
      }
      throw new Error(`Tado network request failed: ${error.message}`);
    }
    const text = await response.text();
    let body;
    try { body = text ? JSON.parse(text) : {}; } catch { body = text; }
    if (!response.ok) {
      const error = new Error(body?.error_description || body?.message || body?.error || `Tado API returned HTTP ${response.status}`);
      error.oauthError = body?.error;
      error.status = response.status;
      throw error;
    }
    return parseJson ? body : body;
  }

  stop() { this.stopped = true; this.ready = false; }
}

function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

module.exports = { TadoXClient };
