'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const schema = JSON.parse(fs.readFileSync(path.join(root, 'config.schema.json'), 'utf8'));
const ui = fs.readFileSync(path.join(root, 'homebridge-ui/public/index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('package version is 0.2.2', () => {
  assert.equal(pkg.version, '0.2.2');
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
