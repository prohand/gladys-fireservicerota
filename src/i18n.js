// -----------------------------------------------------------------------------
// Texts shown to the user by the code (action messages, connection status,
// widget), in the four languages of the manifest. Gladys picks the user's
// language from these multi-language objects, with `en` as the fallback.
// -----------------------------------------------------------------------------

const TEXTS = {
  notConfigured: {
    en: 'Enter your FireServiceRota username and password.',
    fr: 'Saisissez votre identifiant et votre mot de passe FireServiceRota.',
    de: 'Geben Sie Ihren FireServiceRota-Benutzernamen und Ihr Passwort ein.',
    es: 'Introduzca su usuario y contraseña de FireServiceRota.',
  },
  invalidAuth: {
    en: 'Login refused: check the platform, username and password.',
    fr: 'Connexion refusée : vérifiez la plateforme, l’identifiant et le mot de passe.',
    de: 'Anmeldung abgelehnt: Plattform, Benutzername und Passwort prüfen.',
    es: 'Inicio de sesión rechazado: compruebe la plataforma, el usuario y la contraseña.',
  },
  apiUnreachable: {
    en: 'FireServiceRota is unreachable, retrying.',
    fr: 'FireServiceRota est injoignable, nouvel essai en cours.',
    de: 'FireServiceRota ist nicht erreichbar, neuer Versuch läuft.',
    es: 'FireServiceRota no está disponible, reintentando.',
  },
  streamDown: {
    en: 'The real-time incident alerts are disconnected, reconnecting.',
    fr: 'Les alertes d’intervention en temps réel sont déconnectées, reconnexion en cours.',
    de: 'Die Echtzeit-Einsatzalarme sind getrennt, Verbindung wird wiederhergestellt.',
    es: 'Las alertas de intervención en tiempo real están desconectadas, reconectando.',
  },
  connectedAs: {
    en: 'Connected as {name}: {duty}.',
    fr: 'Connecté en tant que {name} : {duty}.',
    de: 'Verbunden als {name}: {duty}.',
    es: 'Conectado como {name}: {duty}.',
  },
  onDuty: { en: 'on duty', fr: 'de garde', de: 'im Dienst', es: 'de guardia' },
  offDuty: { en: 'not on duty', fr: 'pas de garde', de: 'nicht im Dienst', es: 'fuera de guardia' },
  noIncident: {
    en: 'There is no incident to respond to.',
    fr: 'Aucune intervention à laquelle répondre.',
    de: 'Es gibt keinen Einsatz, auf den geantwortet werden kann.',
    es: 'No hay ninguna intervención a la que responder.',
  },
  responseClosed: {
    en: 'The response window of this incident is closed.',
    fr: 'Le délai de réponse à cette intervention est dépassé.',
    de: 'Die Antwortfrist für diesen Einsatz ist abgelaufen.',
    es: 'El plazo de respuesta a esta intervención ha terminado.',
  },
  notOnDutyResponse: {
    en: 'You are not on duty: no response sent.',
    fr: 'Vous n’êtes pas de garde : aucune réponse envoyée.',
    de: 'Sie sind nicht im Dienst: keine Antwort gesendet.',
    es: 'No está de guardia: no se envió ninguna respuesta.',
  },
  acknowledged: {
    en: 'Response sent: you are coming.',
    fr: 'Réponse envoyée : vous venez.',
    de: 'Antwort gesendet: Sie kommen.',
    es: 'Respuesta enviada: acude.',
  },
  rejected: {
    en: 'Response sent: you are not coming.',
    fr: 'Réponse envoyée : vous ne venez pas.',
    de: 'Antwort gesendet: Sie kommen nicht.',
    es: 'Respuesta enviada: no acude.',
  },
};

/**
 * Multi-language text `{ en, fr, de, es }`, with `{placeholders}` replaced.
 * A placeholder value may itself be a multi-language object.
 */
export function t(key, vars = {}) {
  const entry = TEXTS[key];
  if (!entry) {
    throw new Error(`Unknown text: ${key}`);
  }
  const result = {};
  for (const [lang, template] of Object.entries(entry)) {
    result[lang] = template.replace(/\{(\w+)\}/g, (match, name) => {
      const value = vars[name];
      if (value === undefined || value === null) {
        return match;
      }
      return typeof value === 'object' ? (value[lang] ?? value.en) : String(value);
    });
  }
  return result;
}

export const LANGUAGES = ['en', 'fr', 'de', 'es'];
