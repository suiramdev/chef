# Chef mobile (POC)

Client Expo (React Native + TypeScript) qui parle directement au daemon d'un environnement, sans relais.
Il réutilise `@chef/protocol`, `@chef/domain` et `@chef/client-runtime` (connexion, liens, transcript).
Voir la RFC 0001 (environnements distants) et la RFC 0003 (app mobile).

## Ce que fait le POC

- « Add environment » : scan du QR code (`expo-camera`), lien collé, ou saisie à la main de
  l'adresse et d'un code court `XXXX-XXXX` ou du token ; confirmation (machine, adresse, réseau,
  scopes) avant de stocker quoi que ce soit ;
- token stocké dans le Keychain / Keystore (`expo-secure-store`, `localStorage` sur le web) ;
- `hello` à la connexion, reconnexion automatique (backoff à jitter) et relance au retour au premier plan ;
- liste des missions de tous les environnements appairés, groupés par environnement ;
- vue d'un mission : replay paginé puis events en direct, détection des trous de séquence ;
- envoi d'un prompt de suivi, arrêt du run, réponse aux approbations (autoriser une fois / refuser).

## Lancer le daemon avec le listener TCP

```sh
bun run build:daemon
export CHEF_DAEMON_TOKEN="$(openssl rand -base64 32)"
CHEF_DAEMON_TCP=127.0.0.1:8787 node apps/daemon/dist/index.js
```

| Variable                      | Rôle                                                                    |
| ----------------------------- | ----------------------------------------------------------------------- |
| `CHEF_DAEMON_TCP`             | `host:port` du listener (absent : socket Unix seule, comme avant)       |
| `CHEF_DAEMON_TOKEN`           | token obligatoire, 32 caractères minimum                                |
| `CHEF_DAEMON_TOKEN_SCOPES`    | scopes du token, `read,operate` par défaut (`git`, `terminal`, `admin`) |
| `CHEF_DAEMON_ALLOWED_ORIGINS` | origines navigateur autorisées, ex. `http://localhost:8081` pour le web |

Le lien d'appairage s'obtient avec `bun run --cwd apps/daemon pair-link [url-publique]`.

## Appairer un iPhone avec Expo Go et NetBird

Le téléphone et le Mac doivent être sur le même réseau NetBird (auto-hébergé ou netbird.cloud ;
Tailscale marche pareil). L'app accepte le http simple, avec le code ou le token en clair,
uniquement vers :

- localhost, `127.0.0.0/8` et `::1` ;
- la plage `100.64.0.0/10`, utilisée par NetBird et Tailscale ;
- les noms en `*.netbird.cloud` et `*.ts.net` ;
- les domaines listés dans `EXPO_PUBLIC_CHEF_OVERLAY_DOMAINS`, séparés par des virgules, par
  exemple le domaine DNS d'un NetBird auto-hébergé :
  `EXPO_PUBLIC_CHEF_OVERLAY_DOMAINS=netbird.example.org`. La variable est lue au lancement de Metro.

Partout ailleurs, il faut du https : l'écran « Enter by hand » bloque l'adresse avant tout envoi,
et la même règle (`routeSendsTokenInClear`) s'applique à un lien scanné ou collé.

1. Installer NetBird sur l'iPhone et sur le Mac, connectés au même réseau. Noter l'IP NetBird du
   Mac (`netbird status`, une adresse en `100.x.y.z`).
2. Faire écouter le daemon sur cette IP : dans Chef sur le Mac, Settings › Devices, activer
   « Listen on the network » et choisir l'adresse NetBird détectée. Pour un daemon lancé à la
   main : `CHEF_DAEMON_TCP=<ip-netbird>:8787` (cette variable l'emporte sur les réglages). Hors
   overlay : `CHEF_DAEMON_TCP=127.0.0.1:8787` derrière un proxy https (par exemple
   `tailscale serve --bg --https=443 http://127.0.0.1:8787`).
3. Lancer Metro joignable depuis le téléphone :
   `REACT_NATIVE_PACKAGER_HOSTNAME=<ip-netbird> bun run --cwd apps/mobile start`
   (ajouter `EXPO_PUBLIC_CHEF_OVERLAY_DOMAINS=…` ici pour un NetBird auto-hébergé).
4. Ouvrir le projet dans Expo Go (SDK 58) en scannant le QR code d'Expo avec l'appareil photo de
   l'iPhone.
5. Sur le Mac : Settings › Devices › « Pair a device », choisir les accès, puis laisser la
   fenêtre du QR code ouverte. Le code vaut 5 minutes et sert une seule fois.
6. Dans l'app : « Add environment ». Au premier scan, iOS demande l'accès à la caméra
   (texte défini par le plugin `expo-camera` dans `app.json`). Scanner le QR code Chef, ou
   « Enter by hand » avec l'adresse et le code court `XXXX-XXXX` affichés sous le QR code
   (minuscules, tiret absent et confusions `I`/`L`→`1`, `O`→`0` sont corrigés). Le champ
   « Code or token » accepte aussi un `CHEF_DAEMON_TOKEN`.
7. Vérifier la confirmation (machine, adresse, réseau, scopes), corriger au besoin
   « Shown there as », puis « Pair this phone ». Le téléphone apparaît dans Settings › Devices
   sur le Mac.

En cas de problème :

- « This code no longer works » : le code a expiré ou a déjà servi. En refaire un sur le Mac
  (Settings › Devices › Pair a device) et rescanner.
- « Can't reach … » : pas de réponse en 10 secondes. Vérifier que NetBird est connecté sur
  l'iPhone et que « Listen on the network » est actif sur le Mac, sur cette adresse. Le code
  reste valable jusqu'à son expiration : « Try again ».
- « Access revoked » dans Environments : le Mac a révoqué ce téléphone (Settings › Devices ›
  Revoke). « Pair again » refait l'appairage ; « Forget this environment » le retire.
- Caméra refusée : l'écran propose « Open Settings » ; « Paste link » et « Enter by hand »
  restent disponibles. Sur le web sans caméra, seul « No camera here » s'affiche.

Les liens `chef://` ne s'ouvrent pas depuis Expo Go (schéma `exp://`) : il faut un dev build
(`npx expo run:ios` / `run:android`) pour tester l'ouverture directe d'un lien.

### Codes, secrets et tokens

Un code court ou un secret `cps_…` ouvre une seule session `openPairing` de
`@chef/client-runtime/pairing` dès le scan ou la saisie : son aperçu affiche la machine,
l'adresse, le réseau et les scopes sans consommer le code, puis « Pair this phone » appelle
`pair()` sur la même connexion pour obtenir un token d'appareil (`cdt_…`) en envoyant le nom
choisi (« Shown there as ») et la plateforme du téléphone. Retour, Cancel ou sortie de l'écran
ferment la session ; une session qui s'ouvre trop tard est fermée et ignorée. Un code expiré, déjà utilisé, inconnu ou
annulé donne le même écran « This code no longer works ». Sur Environments, un appareil révoqué
depuis le Mac affiche « Access revoked », distinct de « Token refused » (token inconnu du daemon).

Le token long `CHEF_DAEMON_TOKEN` reste accepté : aperçu par `hello`, puis stockage direct.

## Sur le web (pour développer)

```sh
CHEF_DAEMON_ALLOWED_ORIGINS=http://localhost:8081 CHEF_DAEMON_TCP=127.0.0.1:8787 node apps/daemon/dist/index.js
bun run --cwd apps/mobile web
```

Le web lit la caméra si le navigateur en a une ; sinon « Paste link » et « Enter by hand » suffisent.
Pour un code court, activer l'écoute depuis Chef (Settings › Devices) ou un daemon lancé avec
`CHEF_DAEMON_TCP`, puis `bun run --cwd apps/daemon pair-link --offer` affiche le lien et le code.

## Vérifier

```sh
bun run --cwd apps/mobile typecheck
bun run --cwd apps/mobile test   # saisie du code, liens scannés, réseau, erreurs d'appairage
```
