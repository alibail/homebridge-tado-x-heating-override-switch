# Changelog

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
