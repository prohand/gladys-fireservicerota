# FireServiceRota

FireServiceRota: callout alerts and availability of volunteer firefighters

_Alertes d'intervention et disponibilité des pompiers volontaires FireServiceRota / BrandweerRooster dans Gladys._

Receive your FireServiceRota and BrandweerRooster callouts in real time, see whether you are on duty, and acknowledge or reject an incident from Gladys: device, scene triggers and actions, dashboard widget. A port of the Home Assistant [FireServiceRota integration](https://www.home-assistant.io/integrations/fireservicerota/).

An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> Status: in development. Follow the progress in the [issues](https://github.com/prohand/gladys-fireservicerota/issues).

## Install

From Gladys: **Integrations** → external integrations store → **FireServiceRota** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-fireservicerota · Open in a codespace: https://codespaces.new/prohand/gladys-fireservicerota

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-fireservicerota:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
