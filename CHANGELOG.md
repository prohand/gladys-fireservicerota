# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.1.0] - 2026-12-03

### Added

- First version of the FireServiceRota integration, created from the Gladys JavaScript template.
- Login to FireServiceRota or BrandweerRooster with the account username and password (tokens kept in memory, renewed automatically).
- A "FireServiceRota" device per account: on duty, last incident, incident address, and an incident response switch (acknowledge / reject).
- Real-time incident alerts over the FireServiceRota notification stream, with automatic reconnection.
- Scene triggers: new incident, incident updated, duty started or ended, connection lost.
- Scene actions: respond to the incident, refresh the duty status.
- Dashboard widget: last incident, duty, response and connection, with "I am coming" / "Not coming" buttons.
- "Test the connection" button in the configuration screen.
- Documentation in English, French, German and Spanish, and a cover image drawn for the integration.

### Changed

- SDK `@gladysassistant/integration-sdk` checked at its latest version (0.16.1).

### Removed

- The example devices, the Open-Meteo weather driver and the example scene trigger, action and widget of the template.

[Unreleased]: https://github.com/prohand/gladys-fireservicerota/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/prohand/gladys-fireservicerota/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-fireservicerota/releases/tag/v1.1.0
