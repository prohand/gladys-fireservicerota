# FireServiceRota

Receive your **FireServiceRota** and **BrandweerRooster** callouts in Gladys, see whether you are on duty, and tell your station whether you are coming — from a dashboard, a scene or a switch. The integration does what the Home Assistant FireServiceRota integration does.

> **Warning:** never rely on Gladys alone to be alerted of an emergency call. Keep your usual pager or the official app.

## Installation

1. In Gladys, open **Integrations**, then the external integrations store.
2. Search for **FireServiceRota** and click **Install**.
3. Wait for the container to start: the integration shows up in the list.

## Configuration

Open the **Configuration** tab of the integration:

- **Platform**: `BrandweerRooster` (Netherlands, brandweerrooster.nl) or `FireServiceRota` (international, fireservicerota.co.uk) — the site your fire station uses.
- **Username** and **Password**: the account you use in the app.
- **Duty refresh interval**: how often your duty and your response are read (60 s by default). Incidents always arrive in real time.

Save, then click **Test the connection**: Gladys answers with your name and whether you are on duty. The connection status of the integration turns green.

The password is only sent to the platform you chose. If it is refused, Gladys stops trying (to avoid locking your account) until you change the configuration.

## Devices

In **Discovery**, add the **FireServiceRota _your name_** device. It has four features:

| Feature           | Content                                                                        |
| ----------------- | ------------------------------------------------------------------------------ |
| On duty           | `1` when you are on duty according to the rota, `0` otherwise (read-only)      |
| Last incident     | Text of the last callout, received in real time                                |
| Incident address  | Address of the last callout                                                    |
| Incident response | Your response: `1` = I am coming (acknowledge), `0` = I am not coming (reject) |

Switching **Incident response** sends your answer to the platform. Like in Home Assistant, a response is only possible while you are on duty and while the incident can still be answered (`can_respond_until`, or 30 minutes after the callout).

## Scenes and dashboards

**Scene triggers**

- **New incident**: a callout was sent to you. Filter by priority (A1, A2, B1, B2). Variables: text, priority, type, address, latitude, longitude, incident ID, alert time, spoken message (MP3 URL), responder mode.
- **Incident updated**: the incident changed (new address, priority or text). Same variables.
- **Duty started or ended**: filter on the start or the end. Variables: duty, assigned function, end time.
- **FireServiceRota connection lost**: Gladys can no longer receive your callouts (real-time alerts down for more than a minute, service unreachable, login refused). Variable: reason.

Example: on **New incident** with priority A1, turn on the lights of the hallway and announce `{{triggerEvent.data.body}}` on the speaker.

**Scene actions**

- **Respond to the incident**: "I am coming" or "I am not coming" to the current incident. Outputs: response sent (true/false), recorded response, incident ID. A response that cannot be sent (no incident, not on duty, too late) is not an error: check the **Response sent** output.
- **Refresh the duty status**: reads your duty now. Outputs: on duty, assigned function, duty end time, response to the incident.

**Dashboard widget**

The **FireServiceRota** widget shows the last incident (text, address, priority, time), your duty (until when, with which function), your response and the connection. While an incident can be answered, two buttons **I am coming** / **Not coming** send your response after a confirmation.

## Help

A question or a problem? Ask on the [Gladys community forum](https://community.gladysassistant.com) or open an issue on the [GitHub repository](https://github.com/prohand/gladys-fireservicerota/issues).
