# Homebridge Tado X Heating Override Switch

A focused Homebridge plugin that exposes **one master heating switch** for a Tado X home.

- **OFF**: puts every Tado room into persistent manual OFF (frost protection) until schedules are resumed.
- **ON**: resumes the normal Tado schedules for all rooms.
- Reads the real Tado state during startup and polls for changes made in the Tado app.
- Includes a Homebridge Settings UI flow to generate and complete Tado device authorisation.

> This project is an independent community plugin and is not affiliated with or endorsed by Tado.

## Requirements

- Homebridge 1.8.0 or later
- Node.js 20 or later
- A Tado X account and home

## Installation

Install **Homebridge Tado X Heating Override Switch** from the Homebridge UI Plugins page after it is published to the npm registry. You can also install a development checkout from its directory:

```bash
npm install
npm link
```

Then add the platform in Homebridge (or use the plugin's configuration UI):

```json
{
  "platform": "TadoXMaster",
  "name": "Tado X Master Heating",
  "pollInterval": 900
}
```

`pollInterval` is in seconds. It defaults to 900 seconds (15 minutes), and values below 900 are raised to 900. `homeId` is optional; if omitted, the first home on the authorised Tado account is selected.

## Tado authorisation

1. Open the plugin's **Settings** page in Homebridge.
2. Select **Generate Tado authorisation**.
3. Open the displayed Tado authorisation page and approve access.
4. Keep the Settings page open until it confirms success.
5. Restart Homebridge so the running plugin loads the newly saved credentials.

Credentials are stored in Homebridge's private storage with restrictive file permissions. Do not publish, share, or commit credential files, access tokens, refresh tokens, or device codes.

## Behaviour and scope

This plugin deliberately provides one whole-home switch only. It does not expose individual room controls, boosts, hot water, presence, MQTT, Matter, or Home Assistant functionality.

The master switch is considered **OFF** when every room is persistently set to OFF; mixed room states are represented as **ON**. State changes made in the Tado app are detected on the next poll, so they may take up to 15 minutes to appear in HomeKit.

## Development

```bash
npm install
npm run check
npm test
```

## Safety and testing

This plugin changes heating settings for every room in the selected Tado home. Verify the result in the official Tado app after issuing commands. Frost protection remains Tado-managed; this plugin does not disable the device's safety protections. Tado may change its private or undocumented API, which can affect compatibility.

The core whole-home OFF and schedule-resume commands have been tested against a live Tado X home. Compatibility across all Tado account configurations and future API changes is not guaranteed.

## License

MIT. See [LICENSE](LICENSE).
