'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const schema = JSON.parse(fs.readFileSync(path.join(root, 'config.schema.json'), 'utf8'));
const ui = fs.readFileSync(path.join(root, 'homebridge-ui/public/index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('package has a valid release version', () => {
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
});

test('schema exposes the singular Tado platform and 15-minute polling default', () => {
  assert.equal(schema.pluginAlias, 'TadoXMaster');
  assert.equal(schema.pluginType, 'platform');
  assert.equal(schema.singular, true);
  assert.equal(schema.schema.properties.pollInterval.default, 900);
  assert.equal(schema.schema.properties.pollInterval.minimum, 900);
});

test('custom UI provides all platform fields and persists configuration through Homebridge API', () => {
  for (const id of ['config-name', 'config-home-id', 'config-poll-interval']) {
    assert.match(ui, new RegExp(`id="${id}"`));
  }
  assert.match(ui, /homebridge\.getPluginConfig\(\)/);
  assert.match(ui, /homebridge\.updatePluginConfig\(next\)/);
  assert.match(ui, /homebridge\.savePluginConfig\(\)/);
  assert.match(ui, /homebridge\.addEventListener\('ready'/);
});


test('platform updates cached accessories instead of registering duplicates', () => {
  const source = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
  assert.match(source, /updatePlatformAccessories\(/);
  assert.match(source, /registerPlatformAccessories\(/);
});

test('Tado requests have a finite timeout', () => {
  const source = fs.readFileSync(path.join(root, 'lib/tado-client.js'), 'utf8');
  assert.match(source, /REQUEST_TIMEOUT_MS = 15000/);
  assert.match(source, /AbortSignal\.timeout\(REQUEST_TIMEOUT_MS\)/);
});

test('polling schedules the next refresh after the previous one settles', () => {
  const source = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
  assert.match(source, /await this\.refreshState\(\)/);
  assert.match(source, /finally \{\s*this\.scheduleRefresh\(\)/);
});
