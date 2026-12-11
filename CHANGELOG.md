# Changelog

## 0.2.8 — room controls and reliability

- Add optional Individual Rooms mode with one HomeKit switch per Tado room plus a synchronised master switch.
- Add room-specific persistent OFF and room-specific schedule-resume commands.
- Preserve Full House mode as the default and retain the existing master accessory UUID.
- Clamp polling interval to 900–86400 seconds in configuration UI, schema, and runtime.
- Retry transient startup network/API failures with bounded exponential backoff.
- Add PayPal funding metadata and the Homebridge verification badge to the README.
- Expand automated tests for room controls, state mapping, configuration, and retry/polling safeguards.


## 0.2.6 — verification-readiness update

- Update cached platform accessories through Homebridge rather than registering them again.
- Schedule polling only after the previous refresh settles, preventing overlapping refresh cycles.
- Add a 15-second timeout and clearer network error reporting for Tado HTTP requests.
- Make the package-version test independent of a hard-coded release number.
- Expand automated checks for accessory updates, request timeouts, and polling behaviour.
- Refresh compatibility and development documentation.


## 0.2.2 — 2026-12-10

- Replaced the incomplete schema-form handoff with an explicit custom configuration form.
- Added editable accessory name, optional Tado home ID, and polling interval fields.
- Added an explicit Add/Update action that writes the Tado platform block through the Homebridge Plugin UI configuration API.
- Load the existing platform configuration after the Homebridge UI bridge signals that it is ready.
- Kept the Tado device authorisation flow and existing credential storage filename.
- Retained the 900-second (15-minute) minimum polling interval.
- Added automated checks for the package version, schema defaults, UI fields, and configuration-save API calls.

## 0.2.1

- Renamed the npm/Homebridge package to `homebridge-tado-x-heating-override-switch`.
- Preserved the existing HomeKit accessory UUID namespace and Tado credential storage filename for upgrades.
- Prepared repository metadata and documentation for public GitHub hosting.

## 0.2.0

- Added Homebridge Settings UI for Tado device authorisation.
- Set the default polling interval to 15 minutes.
- Removed the unsupported HomeKit `Status Fault` characteristic.
