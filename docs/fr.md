# FireServiceRota

Recevez vos alertes **FireServiceRota** et **BrandweerRooster** dans Gladys, voyez si vous êtes de garde et indiquez à votre caserne si vous venez — depuis un tableau de bord, une scène ou un interrupteur. L'intégration fait ce que fait l'intégration Home Assistant FireServiceRota.

> **Attention :** ne comptez jamais uniquement sur Gladys pour être alerté d'un appel d'urgence. Gardez votre bip ou l'application officielle.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **FireServiceRota** et cliquez sur **Installer**.
3. Attendez le démarrage du conteneur : l'intégration apparaît dans la liste.

## Configuration

Ouvrez l'onglet **Configuration** de l'intégration :

- **Plateforme** : `BrandweerRooster` (Pays-Bas, brandweerrooster.nl) ou `FireServiceRota` (international, fireservicerota.co.uk) — le site utilisé par votre caserne.
- **Identifiant** et **Mot de passe** : le compte de l'application.
- **Intervalle de rafraîchissement de la garde** : fréquence de lecture de votre garde et de votre réponse (60 s par défaut). Les interventions arrivent toujours en temps réel.

Enregistrez, puis cliquez sur **Tester la connexion** : Gladys répond avec votre nom et indique si vous êtes de garde. L'état de connexion de l'intégration passe au vert.

Le mot de passe n'est envoyé qu'à la plateforme choisie. S'il est refusé, Gladys arrête d'essayer (pour ne pas bloquer votre compte) jusqu'à ce que vous modifiiez la configuration.

## Appareils

Dans **Découverte**, ajoutez l'appareil **FireServiceRota _votre nom_**. Il a quatre fonctionnalités :

| Fonctionnalité     | Contenu                                                                     |
| ------------------ | --------------------------------------------------------------------------- |
| On duty (de garde) | `1` quand vous êtes de garde selon le planning, `0` sinon (lecture seule)   |
| Last incident      | Texte de la dernière alerte, reçu en temps réel                             |
| Incident address   | Adresse de la dernière alerte                                               |
| Incident response  | Votre réponse : `1` = je viens (acquitter), `0` = je ne viens pas (refuser) |

Basculer **Incident response** envoie votre réponse à la plateforme. Comme dans Home Assistant, une réponse n'est possible que pendant votre garde et tant que l'intervention accepte des réponses (`can_respond_until`, ou 30 minutes après l'alerte).

## Scènes et tableaux de bord

**Déclencheurs de scène**

- **Nouvelle intervention** : une alerte vous a été envoyée. Filtre par priorité (A1, A2, B1, B2). Variables : texte, priorité, type, adresse, latitude, longitude, ID de l'intervention, heure de l'alerte, message parlé (URL MP3), mode de réponse.
- **Intervention mise à jour** : l'intervention a changé (nouvelle adresse, priorité ou texte). Mêmes variables.
- **Début ou fin de garde** : filtre sur le début ou la fin. Variables : garde, fonction assignée, heure de fin.
- **Connexion FireServiceRota perdue** : Gladys ne peut plus recevoir vos alertes (alertes temps réel coupées depuis plus d'une minute, service injoignable, connexion refusée). Variable : cause.

Exemple : sur **Nouvelle intervention** de priorité A1, allumer les lumières du couloir et annoncer `{{triggerEvent.data.body}}` sur l'enceinte.

**Actions de scène**

- **Répondre à l'intervention** : « Je viens » ou « Je ne viens pas » à l'intervention en cours. Sorties : réponse envoyée (vrai/faux), réponse enregistrée, ID de l'intervention. Une réponse impossible (pas d'intervention, pas de garde, trop tard) n'est pas une erreur : testez la sortie **Réponse envoyée**.
- **Rafraîchir l'état de garde** : lit votre garde maintenant. Sorties : de garde, fonction assignée, heure de fin de garde, réponse à l'intervention.

**Widget de tableau de bord**

Le widget **FireServiceRota** affiche la dernière intervention (texte, adresse, priorité, heure), votre garde (jusqu'à quand, avec quelle fonction), votre réponse et la connexion. Tant que l'intervention accepte des réponses, deux boutons **Je viens** / **Je ne viens pas** envoient votre réponse après confirmation.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-fireservicerota/issues).
