# Homebridge Tado X Heating Override Switch

A Homebridge plugin that exposes **one master heating switch** for a Tado X home.

- **OFF**: puts every Tado room into persistent manual OFF (frost protection) until schedules are resumed.
- **ON**: resumes the normal Tado schedules for all rooms.
- Reads the real Tado state during startup and polls for changes made in the Tado app.
- Includes a Homebridge Settings UI for platform configuration and Tado device authorisation.

> This is an independent community plugin and is not affiliated with, endorsed by, or supported by Tado.

## Requirements

- Homebridge 1.8.0 or later
- Node.js 22 or later (recommended; use a Node.js version supported by your Homebridge installation)
- A Tado X account and home

## Installation

### Install from GitHub

In the Homebridge terminal, run:

```bash
sudo hb-service add git+https://github.com/alibail/homebridge-tado-x-heating-override-switch.git
```

Alternatively, once a release is published to npm, find **Homebridge Tado X Heating Override Switch** in the Homebridge UI Plugins page.

Restart Homebridge after installation.

## Configuration and authorisation

1. In Homebridge, open **Plugins** and select **Homebridge Tado X Heating Override Switch**.
2. Open **Settings**.
3. Set the accessory name. Optionally enter a Tado home ID if the account has more than one home.
4. Set the polling interval. The default and minimum are 900 seconds (15 minutes).
5. Select **Save platform configuration**. The UI adds or updates the `TadoXMaster` platform entry in Homebridge's `config.json`.
6. Select **Generate Tado authorisation**, open the Tado authorisation page, and approve access.
7. Wait for the Settings page to confirm that credentials have been saved, then restart Homebridge.

The UI stores credentials in Homebridge's private storage. Do not publish, share, or commit credential files, access tokens, refresh tokens, or device codes.

If you prefer to add the platform entry manually, its basic form is:

```json
{
  "platform": "TadoXMaster",
  "name": "Master Heating Control",
  "pollInterval": 900
}
```

`homeId` is optional. If omitted, the first home on the authorised Tado account is selected. The polling interval is expressed in seconds; values below 900 are raised to 900.

## Behaviour and scope

This plugin deliberately provides one whole-home switch only. It does not expose individual room controls, boosts, hot water, presence, MQTT, Matter, or Home Assistant functionality.

The master switch is considered **OFF** when every room is persistently set to OFF; mixed room states are represented as **ON**. State changes made in the Tado app are detected on the next poll, so they may take up to the configured polling interval to appear in HomeKit (15 minutes by default).

The OFF action sends a persistent manual OFF setting to each room. The ON action resumes the normal schedules for the home.

## Development

The test suite checks the configuration schema, Settings UI integration, package metadata, cached-accessory update path, request timeout configuration, and non-overlapping polling schedule.

```bash
npm install
npm run check
npm test
npm pack --dry-run
```

## Safety and compatibility

This plugin changes heating settings for every room in the selected Tado home. Verify the result in the official Tado app after issuing commands. Frost protection and other device safety protections remain managed by Tado.

The plugin communicates with Tado endpoints that may change without notice. Compatibility with every Tado account configuration and future API changes is not guaranteed. If the account contains multiple homes, set the intended home ID explicitly in the plugin Settings.

The plugin has been exercised on a Raspberry Pi running Homebridge 2.5.x and Node.js 22.17.0. Automated tests run in GitHub Actions on Node.js 24. Other hardware, Homebridge versions, and Node.js versions should be tested before relying on them.

## License

MIT. See [LICENSE](LICENSE).
