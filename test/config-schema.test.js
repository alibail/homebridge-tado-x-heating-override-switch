'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { TadoXClient } = require('../lib/tado-client');
const { isPersistentlyOff, MIN_POLL_SECONDS, MAX_POLL_SECONDS } = require('../index');

const root = path.join(__dirname, '..');
const schema = JSON.parse(fs.readFileSync(path.join(root, 'config.schema.json'), 'utf8'));
const ui = fs.readFileSync(path.join(root, 'homebridge-ui/public/index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

 test('package has a valid 0.2.8 release version and PayPal funding metadata', () => {
  assert.equal(pkg.version, '0.2.8');
  assert.deepEqual(pkg.funding, { type: 'paypal', url: 'https://paypal.me/alistairuk' });
});

test('schema exposes the platform, default Full House mode, and bounded polling', () => {
  assert.equal(schema.pluginAlias, 'TadoXMaster');
  assert.equal(schema.pluginType, 'platform');
  assert.equal(schema.singular, true);
  assert.equal(schema.schema.properties.pollInterval.default, MIN_POLL_SECONDS);
  assert.equal(schema.schema.properties.pollInterval.minimum, MIN_POLL_SECONDS);
  assert.equal(schema.schema.properties.pollInterval.maximum, MAX_POLL_SECONDS);
  assert.equal(schema.schema.properties.controlMode.default, 'fullHouse');
  assert.deepEqual(schema.schema.properties.controlMode.enum, ['fullHouse', 'rooms']);
});

test('custom UI exposes and persists mode and polling configuration', () => {
  for (const id of ['config-name', 'config-home-id', 'config-poll-interval', 'config-control-mode']) {
    assert.match(ui, new RegExp(`id="${id}"`));
  }
  assert.match(ui, /max="86400"/);
  assert.match(ui, /homebridge\.getPluginConfig\(\)/);
  assert.match(ui, /homebridge\.updatePluginConfig\(next\)/);
  assert.match(ui, /homebridge\.savePluginConfig\(\)/);
  assert.match(ui, /homebridge\.addEventListener\('ready'/);
});

test('master accessory UUID seed remains compatible with 0.2.7', () => {
  const source = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
  assert.match(source, /ACCESSORY_UUID_NAMESPACE}:\$\{this\.client\.homeId\}`/);
  assert.match(source, /room:\$\{roomId\}/);
});

test('room OFF is recognised only for persistent manual OFF', () => {
  assert.equal(isPersistentlyOff({ setting: { power: 'OFF' }, manualControlTermination: { type: 'MANUAL' } }), true);
  assert.equal(isPersistentlyOff({ setting: { power: 'OFF' }, manualControlTermination: { type: 'TIMER' } }), false);
  assert.equal(isPersistentlyOff({ setting: { power: 'ON' }, manualControlTermination: { type: 'MANUAL' } }), false);
});

test('Tado client sends room-specific persistent OFF and schedule-resume requests', async () => {
  const client = new TadoXClient({ storagePath: '/tmp', log: { info() {}, warn() {} }, homeId: '123' });
  const calls = [];
  client.apiRequest = async (url, options = {}) => { calls.push({ url, options }); return {}; };
  await client.turnOffRoom('7');
  await client.resumeRoomSchedule('7');
  assert.match(calls[0].url, /\/homes\/123\/rooms\/7\/manualControl/);
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    setting: { power: 'OFF', isBoost: false, temperature: null },
    termination: { type: 'MANUAL' },
  });
  assert.match(calls[1].url, /\/homes\/123\/rooms\/7\/resumeSchedule/);
  assert.equal(calls[1].options.method, 'POST');
});

test('whole-home OFF delegates to individual room OFF and reports partial failures', async () => {
  const client = new TadoXClient({ storagePath: '/tmp', log: { info() {}, warn() {} }, homeId: '123' });
  client.getRooms = async () => [{ id: 1, name: 'Living Room' }, { id: 2, name: 'Bedroom' }];
  const called = [];
  client.turnOffRoom = async (id) => { called.push(id); if (id === 2) throw new Error('failed'); };
  await assert.rejects(client.turnOffAllRooms(), /Bedroom/);
  assert.deepEqual(called, [1, 2]);
});

test('startup retry uses bounded increasing delays for transient errors', () => {
  const source = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
  assert.match(source, /STARTUP_RETRY_SECONDS = \[30, 60, 120, 300\]/);
  assert.match(source, /isTransientStartupError/);
  assert.match(source, /await delay\(waitSeconds \* 1000\)/);
});

test('platform updates and unregisters cached accessories without duplicate registration', () => {
  const source = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
  assert.match(source, /updatePlatformAccessories\(/);
  assert.match(source, /registerPlatformAccessories\(/);
  assert.match(source, /unregisterPlatformAccessories\(/);
});

test('Tado requests have a finite timeout', () => {
  const source = fs.readFileSync(path.join(root, 'lib/tado-client.js'), 'utf8');
  assert.match(source, /REQUEST_TIMEOUT_MS = 15000/);
  assert.match(source, /AbortSignal\.timeout\(REQUEST_TIMEOUT_MS\)/);
});

test('polling schedules the next refresh after the previous one settles', () => {
  const source = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
  assert.match(source, /await this\.refreshState\(\)/);
  assert.match(source, /finally \{ this\.scheduleRefresh\(\)/);
});
