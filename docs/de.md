# FireServiceRota

Empfangen Sie Ihre **FireServiceRota**- und **BrandweerRooster**-Alarme in Gladys, sehen Sie, ob Sie Dienst haben, und teilen Sie Ihrer Wache mit, ob Sie kommen — über ein Dashboard, eine Szene oder einen Schalter. Die Integration macht dasselbe wie die FireServiceRota-Integration von Home Assistant.

> **Achtung:** Verlassen Sie sich nie allein auf Gladys, um über einen Notruf alarmiert zu werden. Behalten Sie Ihren Pager oder die offizielle App.

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **FireServiceRota** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container gestartet ist: Die Integration erscheint in der Liste.

## Konfiguration

Öffnen Sie den Reiter **Konfiguration** der Integration:

- **Plattform**: `BrandweerRooster` (Niederlande, brandweerrooster.nl) oder `FireServiceRota` (international, fireservicerota.co.uk) — die Website Ihrer Wache.
- **Benutzername** und **Passwort**: das Konto Ihrer App.
- **Aktualisierungsintervall des Dienstes**: wie oft Ihr Dienst und Ihre Antwort gelesen werden (standardmäßig 60 s). Einsätze kommen immer in Echtzeit.

Speichern Sie und klicken Sie auf **Verbindung testen**: Gladys antwortet mit Ihrem Namen und ob Sie Dienst haben. Der Verbindungsstatus der Integration wird grün.

Das Passwort wird nur an die gewählte Plattform gesendet. Wird es abgelehnt, versucht Gladys es nicht weiter (damit Ihr Konto nicht gesperrt wird), bis Sie die Konfiguration ändern.

## Geräte

Fügen Sie unter **Erkennung** das Gerät **FireServiceRota _Ihr Name_** hinzu. Es hat vier Funktionen:

| Funktion          | Inhalt                                                                       |
| ----------------- | ---------------------------------------------------------------------------- |
| On duty           | `1`, wenn Sie laut Dienstplan Dienst haben, sonst `0` (nur lesbar)           |
| Last incident     | Text des letzten Alarms, in Echtzeit empfangen                               |
| Incident address  | Adresse des letzten Alarms                                                   |
| Incident response | Ihre Antwort: `1` = ich komme (bestätigen), `0` = ich komme nicht (ablehnen) |

Das Umschalten von **Incident response** sendet Ihre Antwort an die Plattform. Wie in Home Assistant ist eine Antwort nur während Ihres Dienstes möglich und solange der Einsatz Antworten annimmt (`can_respond_until` oder 30 Minuten nach dem Alarm).

## Szenen und Dashboards

**Szenen-Auslöser**

- **Neuer Einsatz**: Ihnen wurde ein Alarm gesendet. Filter nach Priorität (A1, A2, B1, B2). Variablen: Text, Priorität, Art, Adresse, Breitengrad, Längengrad, Einsatz-ID, Alarmzeit, gesprochene Nachricht (MP3-URL), Antwortmodus.
- **Einsatz aktualisiert**: Der Einsatz hat sich geändert (neue Adresse, Priorität oder neuer Text). Gleiche Variablen.
- **Dienstbeginn oder -ende**: Filter auf Beginn oder Ende. Variablen: Dienst, zugewiesene Funktion, Endzeit.
- **FireServiceRota-Verbindung verloren**: Gladys kann Ihre Alarme nicht mehr empfangen (Echtzeitalarme seit über einer Minute unterbrochen, Dienst nicht erreichbar, Anmeldung abgelehnt). Variable: Ursache.

Beispiel: Bei **Neuer Einsatz** mit Priorität A1 das Flurlicht einschalten und `{{triggerEvent.data.body}}` über den Lautsprecher ansagen.

**Szenen-Aktionen**

- **Auf den Einsatz antworten**: „Ich komme“ oder „Ich komme nicht“ zum laufenden Einsatz. Ausgaben: Antwort gesendet (wahr/falsch), erfasste Antwort, Einsatz-ID. Eine nicht mögliche Antwort (kein Einsatz, kein Dienst, zu spät) ist kein Fehler: Prüfen Sie die Ausgabe **Antwort gesendet**.
- **Dienststatus aktualisieren**: liest Ihren Dienst sofort. Ausgaben: im Dienst, zugewiesene Funktion, Dienstende, Antwort auf den Einsatz.

**Dashboard-Widget**

Das Widget **FireServiceRota** zeigt den letzten Einsatz (Text, Adresse, Priorität, Uhrzeit), Ihren Dienst (bis wann, mit welcher Funktion), Ihre Antwort und die Verbindung. Solange ein Einsatz Antworten annimmt, senden zwei Tasten **Ich komme** / **Komme nicht** Ihre Antwort nach einer Bestätigung.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Gladys-Community-Forum](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-fireservicerota/issues).
