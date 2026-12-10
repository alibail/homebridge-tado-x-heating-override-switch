'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const CLIENT_ID = '1bb50063-6b0c-4d11-bd99-387f4a91cc46';
const AUTH_BASE = 'https://login.tado.com/oauth2';

(async () => {
  const { HomebridgePluginUiServer, RequestError } = await import('@homebridge/plugin-ui-utils');

  class TadoUiServer extends HomebridgePluginUiServer {
    constructor() {
      super();
      this.pending = null;
      this.tokenFile = path.join(this.homebridgeStoragePath, 'tado-x-master-tokens.json');
      this.onRequest('/status', this.status.bind(this));
      this.onRequest('/start', this.startAuthorisation.bind(this));
      this.onRequest('/poll', this.pollAuthorisation.bind(this));
      this.ready();
    }

    async status() {
      try {
        const tokens = JSON.parse(await fs.readFile(this.tokenFile, 'utf8'));
        return { authorised: Boolean(tokens.refresh_token) };
      } catch {
        return { authorised: false };
      }
    }

    async startAuthorisation() {
      const response = await fetch(`${AUTH_BASE}/device_authorize?client_id=${CLIENT_ID}&scope=offline_access`, { method: 'POST', headers: { Accept: 'application/json' } });
      const data = await response.json();
      if (!response.ok || !data.device_code || !data.user_code) {
        throw new RequestError(data.error_description || data.error || `Tado authorisation request failed (HTTP ${response.status}).`, { status: response.status });
      }
      this.pending = {
        deviceCode: data.device_code,
        interval: Math.max(5, Number(data.interval) || 5),
        expiresAt: Date.now() + (Number(data.expires_in) || 300) * 1000,
      };
      return {
        verificationUri: data.verification_uri_complete || data.verification_uri || 'https://login.tado.com/oauth2/device',
        userCode: data.user_code,
        interval: this.pending.interval,
        expiresIn: Math.max(0, Math.floor((this.pending.expiresAt - Date.now()) / 1000)),
      };
    }

    async pollAuthorisation() {
      if (!this.pending) throw new RequestError('Start a new authorisation request first.', { status: 400 });
      if (Date.now() >= this.pending.expiresAt) {
        this.pending = null;
        return { status: 'expired' };
      }
      const url = new URL(`${AUTH_BASE}/token`);
      url.searchParams.set('client_id', CLIENT_ID);
      url.searchParams.set('device_code', this.pending.deviceCode);
      url.searchParams.set('grant_type', 'urn:ietf:params:oauth:grant-type:device_code');
      const response = await fetch(url, { method: 'POST', headers: { Accept: 'application/json' } });
      const data = await response.json();
      if (!response.ok) {
        if (data.error === 'authorization_pending') return { status: 'pending' };
        if (data.error === 'slow_down') {
          this.pending.interval += 5;
          return { status: 'pending', interval: this.pending.interval };
        }
        if (data.error === 'expired_token' || data.error === 'access_denied') {
          this.pending = null;
          return { status: 'expired', message: data.error_description || data.error };
        }
        throw new RequestError(data.error_description || data.error || `Tado token request failed (HTTP ${response.status}).`, { status: response.status });
      }
      if (!data.refresh_token || !data.access_token) throw new RequestError('Tado returned an incomplete token response.', { status: 502 });
      data.expires_at = Date.now() + (Number(data.expires_in) || 600) * 1000;
      await fs.mkdir(this.homebridgeStoragePath, { recursive: true });
      const tempFile = `${this.tokenFile}.tmp`;
      await fs.writeFile(tempFile, JSON.stringify(data, null, 2), { mode: 0o600 });
      await fs.rename(tempFile, this.tokenFile);
      this.pending = null;
      return { status: 'success' };
    }
  }

  new TadoUiServer();
})().catch((error) => {
  // The Homebridge UI process captures stderr in its own log.
  process.stderr.write(`Tado X UI server failed: ${error.message}\n`);
  process.exitCode = 1;
});
