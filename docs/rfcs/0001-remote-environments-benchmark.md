# RFC 0001 — Benchmark : comment les autres font

> **Superseded by [RFC 0006: servers and organizations](./0006-servers-and-organizations.md).** Kept for history.

- Statut : annexe de recherche de [RFC 0001](./0001-remote-environments.md), qu'elle ne modifie pas
- Date de vérification : 21 octobre 2026
- Méthode : lecture des docs publiques et, quand le code est ouvert, du code source. Pour T3 Code, le dépôt
  `pingdotgg/t3code` a été lu au commit `f9dd2591` (20 oct. 2026), en particulier `docs/internals/*` et
  `docs/user/*`. Chaque affirmation renvoie à une source. Ce qui n'a pas pu être vérifié est listé à la fin
  (§6) et n'est pas utilisé dans les recommandations.

---

## 0. Résumé

1. **T3 Code a déjà construit presque exactement l'architecture de la RFC**, avec le même vocabulaire
   (« environment » = un serveur, sa machine, ses fichiers, ses credentials et son état) et la même stack
   (Electron, serveur Node, Effect RPC sur WebSocket). C'est une validation forte de la fédération côté client
   (§3.1 de la RFC), et une mine de détails d'implémentation sous licence MIT.
2. **Le marché se partage en deux modèles.** D'un côté le _self-hosted fédéré_ (T3 Code, Codex app en SSH, Zed,
   VS Code Remote, opencode), où chaque machine reste souveraine et où le client agrège. De l'autre le _hub cloud_
   (Capy, Cursor, Claude Code Remote Control, Omnara, Happy), où un serveur central stocke le transcript ou relaie
   le trafic et où la machine se connecte en sortant. Chef a raison de partir sur le premier modèle : c'est le seul
   qui ne demande pas d'héberger un service.
3. **Personne ne fait de « migration live », mais tout le monde finit par faire du handoff explicite.** Codex
   (« Hand off »), Capy (« Continue on ») et T3 Code (handoff de contexte budgété) déplacent un thread en
   transférant son état Git et son contexte de conversation, pas la session du SDK. Le NG2 de la RFC est donc trop
   strict à moyen terme.
4. **Les push notifications mobiles exigent un relais chez tout le monde.** T3 Code le dit explicitement : une
   connexion directe ou Tailscale ne permet pas de push en arrière-plan, il faut T3 Connect. Claude, Cursor et Happy
   passent aussi par leur serveur. Le « notifier minimal » de la RFC (§8) est la bonne approche pour un seul
   utilisateur, mais il doit être conçu comme un vrai produit (événements, présence, deep links).
5. **Une seule URL par environnement ne suffit pas.** T3 Code stocke une liste ordonnée de routes (LAN, Tailscale,
   SSH, relais), découvre de nouvelles routes et revient à la plus rapide. Codex et Zed se branchent directement sur
   `~/.ssh/config`. Le registre `environments.json` de la RFC doit prévoir plusieurs routes dès le départ.
6. **Le meilleur onboarding d'un VPS, c'est « ajoute un host SSH, l'app installe et lance le serveur ».** Codex,
   T3 Code, Zed et VS Code le font tous. Ça rend le packaging (étape 6) et le tunnel (étape 5) indissociables : il
   faut les regrouper.
7. **Les permissions sont portées par chaque méthode RPC, pas par la socket.** Chez T3 Code, chaque RPC déclare un
   scope, et un appairage délègue un ensemble de scopes. C'est la réponse directe à la Q8 de la RFC, et c'est
   beaucoup moins cher à faire dès le protocole v1 qu'à rattraper plus tard.
8. **Les meilleures idées UX ne sont pas réseau.** Elles portent sur le cycle de vie des threads, côté serveur :
   « settle » automatique à la fusion de la PR ou après inactivité, snooze, répartition automatique des nouveaux
   threads entre machines, fetch de la base avant le worktree, « garder la machine éveillée tant qu'un agent
   tourne », et la file d'attente pour une machine hors ligne.

---

## 1. Fiches par produit

### 1.1 T3 Code (t3.codes, `pingdotgg/t3code`), open source MIT

- **Architecture** : un serveur Node WebSocket encapsule les CLI des providers (Claude Code, Codex, Cursor, Grok,
  OpenCode, Antigravity) et sert trois clients : le web (hébergé sur app.t3.codes ou servi en local par `npx t3`),
  le desktop Electron (qui embarque un serveur) et le mobile React Native.
  [AGENTS.md](https://github.com/pingdotgg/t3code/blob/main/AGENTS.md),
  [README](https://github.com/pingdotgg/t3code/blob/main/README.md)
- **Frontière** : « T3 Code keeps execution in the environment that owns the workspace… A remote client must never
  substitute its own filesystem, provider credentials, or machine state for the environment's. » Le renderer du
  desktop respecte la même frontière que les clients distants.
  [overview.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/overview.md)
- **Protocole** : contrat typé dans `packages/contracts` (Effect `Rpc`/`RpcGroup`), sur HTTP + WebSocket. Des
  abonnements limitent ce qu'on reçoit : « a client viewing one thread does not pay for every thread's history ».
  La compatibilité passe par des **capacités annoncées dans le descripteur d'environnement**
  (`threadPullRequests: true`, etc.), jamais par la version du client. Les events persistés doivent rester
  décodables au replay. [overview.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/overview.md)
- **Source de vérité** : un event log avec projections, un reçu de commande et une outbox, écrits dans la même
  transaction. Un ack signifie « l'intention est committée », pas « le travail est fait ». Les effets de bord passent
  par un worker séparé. [overview.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/overview.md)
- **Multi-machines** : « Identity is independent of the route. » L'ID d'environnement est stable, les connexions
  sauvegardées sont locales au client, et l'identité de dépôt peut corréler des clones entre environnements mais
  « never routes work between them ». Chaque environnement a une **liste ordonnée de routes** (LAN, Tailscale,
  SSH, T3 Connect, URL publique). Le client prend la première qui répond, re-teste les meilleures toutes les minutes
  et apprend les adresses LAN et tailnet que le serveur annonce.
  [remote.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/remote.md),
  [remote-access.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md)
- **SSH géré par le desktop** : on saisit `user@host` ou un alias. T3 Code télécharge le serveur dans
  `~/.t3/runtime` sur l'hôte, le démarre ou réutilise celui qui tourne, puis ouvre le port-forward. Il n'arrête
  que le serveur qu'il a lui-même lancé. Les CLI des providers doivent être dans le `PATH` d'un login shell non
  interactif. [remote-access.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md),
  [remote.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/remote.md)
- **Auth** : appairage par lien ou QR (`t3 pair`), avec le secret dans le _fragment_ de l'URL pour qu'il ne parte
  jamais vers l'origine hébergée. Les sessions sont scopées (`terminal:operate`, `orchestration:operate`,
  `filesystem:read`…), et **chaque RPC déclare le scope requis**, vérifié par un middleware. Il y a des tickets
  WebSocket courts pour garder les tokens longs hors des URL, du DPoP en option et la révocation par session.
  [environment-auth.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/environment-auth.md)
- **Reconnexion** : un seul « supervisor » de retry par environnement, dans `packages/client-runtime` partagé
  entre web, desktop et mobile. Backoff exponentiel avec jitter, plafonné à 5 min. Au retour au premier plan, on
  sonde la session avant de reconnecter, sauf après une longue suspension mobile, où la socket est remplacée
  d'office. « Transport health and data freshness are separate. » Les projections en cache restent lisibles hors
  ligne sans faire croire à une connexion vivante. Le desktop garde montés tous les threads en cours pour ne pas
  avoir à les rejouer.
  [connection-runtime.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/connection-runtime.md)
- **Relais optionnel (T3 Connect)** : identité Clerk. Le relais est un « trusted broker » : il fait émettre par
  l'environnement un credential d'amorçage lié à la clé DPoP du client, puis le trafic passe par un tunnel managé
  vers l'environnement, **sans être proxifié** par le Worker du relais.
  [t3-connect.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/t3-connect.md)
- **Mobile et notifications** : apps iOS et Android, notifications (fin, échec, approbation, question), Live
  Activities sur iOS et activité continue sur Android. « Background delivery requires T3 Connect; a direct or
  Tailscale connection alone does not enable push notifications. »
  [mobile-notifications.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/mobile-notifications.md)
- **Service et mises à jour** : `t3 service install` (systemd ou launchd utilisateur), `service.env` et
  `t3 update`. Un _launcher_ stable démarre la nouvelle version en essai, la fait migrer et l'arrête à une
  « activation gate », puis commite. En cas d'échec, il restaure le snapshot SQLite (main, WAL, shm) pris avant la
  mise à jour. [background-service.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/background-service.md),
  [server-updates.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/server-updates.md)
- **UX notables** :
  - répartition automatique des nouveaux threads entre machines (préférences Prefer / Normal / Less often /
    Manual only, selon CPU et RAM), avec un choix stable une fois fait ;
  - « Settle » automatique après 3 jours d'inactivité ou à la fusion de la PR, évalué **côté serveur sans
    client** ;
  - snooze, qui réveille quand même le thread sur une approbation ou un échec ;
  - le même prompt envoyé à plusieurs modèles, avec un thread et un worktree par modèle ;
  - des checkpoints en refs Git cachées ;
  - une option « desktop sans environnement local » ;
  - un serveur MCP pour que des agents extérieurs pilotent les threads ;
  - des handoffs de contexte « budgetés » (une sélection de messages intacts, pas un résumé).

  Sources : [remote-access.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md),
  [thread-sidebar.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/thread-sidebar.md),
  [portable-handoffs.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/portable-handoffs.md),
  [overview.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/overview.md)

- **Modèle économique** : gratuit, on apporte son abonnement (« doesn't resell tokens »). [t3.codes](https://t3.codes)

### 1.2 Capy (capy.ai), SaaS cloud-first avec appareils appairés

- **Architecture** : un hub cloud. Chaque thread cloud tourne sur sa propre microVM Firecracker (Ubuntu 24.04,
  dépôts clonés sous `/workspace`, sans SSH, avec un bureau XFCE streamé). Le disque survit au sommeil, pas les
  processus. [docs.capy.ai/machines](https://docs.capy.ai/machines)
- **Hybride** : l'app desktop appaire l'ordinateur comme « device ». Le sélecteur **Run on** propose cloud,
  autre device ou cet ordinateur, avec trois modes : _New worktree_ (par défaut, depuis la dernière base distante),
  _Existing worktree_ ou _Current checkout_. « Scan a folder » relie des clones existants en comparant leurs remotes
  Git. [desktop.md](https://docs.capy.ai/desktop.md)
- **Source de vérité** : le cloud de Capy stocke les threads, y compris ceux qui tournent sur un device. Les
  fichiers restent sur le disque, mais tout ce que l'agent lit ou imprime passe dans le transcript.
  [security.md](https://docs.capy.ai/admin/security.md)
- **Hors ligne** : un thread sur un device qui dort attend jusqu'à 24 h, puis reprend tout seul. Un checkpoint
  cloud du travail non commité permet de basculer automatiquement le thread vers le cloud.
  [desktop.md](https://docs.capy.ai/desktop.md)
- **Move / « Continue on »** : déplace la branche et les commits, même non poussés, ainsi que le staged, l'unstaged
  et l'untracked, chacun dans son état. Ne déplace pas le `.gitignore`, les fichiers non suivis de plus de 2 Mo ni
  les processus. Le move termine le tour en cours, et l'agent reprend avec une note qui décrit ce qui a bougé. Il est
  refusé pendant un merge ou un rebase. Il ne pousse jamais sur GitHub. [desktop.md](https://docs.capy.ai/desktop.md)
- **Auth et credentials** : un device est _Personal_ par défaut, et chaque demande d'utilisation par un thread venu
  d'ailleurs est soumise à approbation. Sur un device, l'agent utilise les credentials git locaux. Les machines
  cloud n'ont pas de token GitHub. [security.md](https://docs.capy.ai/admin/security.md)
- **Parallélisme** :
  - des subagents sur la machine du parent (lecture seule) ou sur une machine fraîche (écriture), en parallèle ou
    empilés, jusqu'à 3 niveaux ;
  - des « Captains », agents longue durée qui pilotent une équipe de threads et peuvent tourner sur un device ;
  - des réveils sur événement (CI, review, timer).

  Sources : [subagents](https://docs.capy.ai/subagents), [captains](https://docs.capy.ai/captains),
  [async-work](https://docs.capy.ai/async-work)

- **Mobile** : on suit les threads d'un device depuis n'importe quel navigateur, téléphone compris, avec des
  notifications. « Keep awake while agents are running » existe par device. [desktop.md](https://docs.capy.ai/desktop.md)
- **Prix** : Lite à 20 $/mois, Pro à 100 $, Max à partir de 200 $. Les VM coûtent de 0,10 à 3,20 $/h. On peut
  apporter son abonnement Codex, Copilot ou SuperGrok. [capy.ai](https://capy.ai),
  [machines](https://docs.capy.ai/machines)

### 1.3 OpenAI Codex (app desktop + mobile + cloud)

- **Hôte SSH** : l'app lit les alias concrets de `~/.ssh/config`, puis **démarre le `codex app-server` distant via
  SSH** dans le login shell de l'utilisateur distant. Les projets, les credentials et les outils viennent de l'hôte.
  La doc dit explicitement de ne pas exposer les transports de l'app-server sur un réseau partagé, et de préférer un
  VPN ou un mesh. [learn.chatgpt.com/docs/remote-connections](https://learn.chatgpt.com/docs/remote-connections)
- **Handoff entre hôtes** : déplace une conversation et son état Git entre l'ordinateur local et un hôte distant.
  Il faut un projet enregistré pour le même dépôt sur la destination. L'app crée ou réutilise un worktree, et
  interrompt la réponse en cours avant le transfert. [remote-connections](https://learn.chatgpt.com/docs/remote-connections)
- **Mobile** : appairage par QR, **par paire téléphone ↔ hôte**. Un relais sécurisé garde les machines joignables
  sans les exposer à Internet. On peut approuver, relire les diffs et être notifié. L'option « Keep this Mac awake »
  est disponible. [remote-connections](https://learn.chatgpt.com/docs/remote-connections)
- **Protocole** : l'app-server parle JSON-RPC 2.0 sur stdio, avec un WebSocket expérimental
  (`codex app-server --listen ws://…`). TLS et un bearer sont recommandés hors local.
  [app-server](https://developers.openai.com/codex/app-server.md)
- **Cloud** : des conteneurs gérés par OpenAI. Le script de setup a accès au réseau, mais la phase agent est
  hors ligne par défaut, avec une liste d'autorisation de domaines.
  [cloud environments](https://learn.chatgpt.com/docs/environments/cloud-environments)

### 1.4 Claude Code : Remote Control, cloud et mobile

- **Remote Control** : la session tourne sur la machine, et claude.ai/code ou l'app mobile n'en sont qu'une
  « fenêtre ». Le trafic est **uniquement sortant** (HTTPS vers l'API Anthropic, aucun port entrant), avec des
  credentials courts à usage unique, et **le transcript est stocké chez Anthropic**. Il existe un mode serveur
  (`claude remote-control --spawn worktree`, `--capacity` à 32 par défaut). Il faut un login d'abonnement complet :
  ni clé API, ni `setup-token`. Sur Team et Enterprise, un Owner doit activer la fonction.
  [code.claude.com/docs/en/remote-control](https://code.claude.com/docs/en/remote-control)
- **Notifications** : push « when Claude decides » ou « when actions required ». Elles sont supprimées pendant
  qu'on tape dans le terminal. `CLAUDE_CLIENT_PRESENCE_FILE` étend cette suppression : pas de push tant qu'un
  fichier marqueur existe. [remote-control](https://code.claude.com/docs/en/remote-control)
- **Trusted Devices** : chaque appareil est enrôlé avec sa propre clé, et il faut une connexion de moins de 18 h,
  renouvelable par biométrie ou passkey. [remote-control](https://code.claude.com/docs/en/remote-control)
- **Dialogs** : les permissions et les questions restent ouvertes indéfiniment. Les autres dialogs expirent au bout
  de 5 min avec une action par défaut (`dialogExpiry`). [remote-control](https://code.claude.com/docs/en/remote-control)
- **Cloud** : `claude --cloud`, puis `--teleport` pour rapatrier une session cloud et sa branche dans le terminal
  (même dépôt, état Git propre, branche poussée). [claude-code-on-the-web](https://code.claude.com/docs/en/claude-code-on-the-web)
- **Pertinence pour Chef** : Chef pilote Claude via le SDK avec des comptes abonnement. Rien n'indique que les
  sessions SDK de Chef puissent s'exposer en Remote Control **(à vérifier)**. Ce n'est de toute façon pas une base
  d'architecture, puisque le transcript sort chez Anthropic et que l'activation dépend d'un admin Team.

### 1.5 Cursor : Cloud Agents, Self-Hosted Machines, iOS

- **Modèle** : la boucle de l'agent, l'inférence et le planning tournent dans le cloud de Cursor. Le _worker_
  (`agent worker start`) exécute les outils (fichiers, terminal, MCP local) sur la machine, via une **connexion
  HTTPS sortante longue**, sans port entrant. On choisit entre « My Machines » (perso, plusieurs agents par
  machine) et « Team Pools » (un agent par machine, avec un contrôleur d'autoscaling).
  [self-hosted](https://cursor.com/docs/cloud-agent/self-hosted)
- **Mobile** : l'app iOS est « cache-first », envoie un push à la fin d'un tour et suit jusqu'à 8 agents en Live
  Activities. Elle permet aussi la review et le merge de PR. Le Remote Control passe une session locale sur le
  worker de la machine. [mobile](https://cursor.com/docs/cloud-agent/mobile)

### 1.6 Happy (happy.engineering) et Omnara

- **Happy** : une CLI ou une app desktop sur la machine, un relais et une app mobile. Le relais ne stocke et ne
  transmet **que des blobs chiffrés de bout en bout** : appairage par QR avec clé publique éphémère, une clé par
  session, des push chiffrés. Le serveur est open source et auto-hébergeable, et les messages restent en file quand
  l'un des côtés est hors ligne. La CLI est passée en maintenance au profit d'une app desktop.
  [how-it-works](https://happy.engineering/docs/how-it-works/),
  [happy-server](https://github.com/slopus/happy-server), [docs](https://happy.engineering/docs/)
- **Omnara** : un daemon `omnarad` par machine, qui se connecte en sortant (HTTPS + WebSocket) au control plane
  (Postgres, Redis, workers stateless). Il s'installe dans `~/.omnarad` comme service utilisateur systemd ou
  launchd et **se met à jour tout seul** à partir du manifeste enregistré par l'installeur. Si le laptop est hors
  ligne, la session peut migrer vers une sandbox cloud.
  [architecture](https://docs.omnara.com/self-hosting/architecture),
  [remote sandboxing](https://docs.omnara.com/remote-sandboxing)

### 1.7 Conductor (conductor.build)

- **Local** : une app Mac, avec un worktree et une branche par workspace. Elle **fait un fetch d'`origin` avant de
  créer le worktree**. Elle copie les fichiers ignorés listés dans « Files to copy » ou `.worktreeinclude`, lance un
  script de setup et réserve une plage de ports par workspace (`CONDUCTOR_PORT`). « Workspace isolation is
  development isolation, not a security boundary. »
  [git-worktrees](https://www.conductor.build/docs/concepts/git-worktrees),
  [run-claude-code-with-git-worktrees](https://www.conductor.build/docs/guides/git-worktrees/run-claude-code-with-git-worktrees)
- **Cloud** : des sandboxes Vercel (8 vCPU, 16 Go). Mise en veille après 4 h sans activité, et durée de vie
  maximale de 23 h 50. On y accède avec « Open via SSH », une synchro **à sens unique** du cloud vers le Mac et du
  port-forward. Les chats sont stockés chez Conductor. Inclus dans les plans Pro, Teams et Enterprise.
  [cloud](https://www.conductor.build/docs/cloud),
  [working-with-cloud-workspaces](https://www.conductor.build/docs/cloud/working-with-cloud-workspaces),
  [faq](https://www.conductor.build/docs/cloud/faq)

### 1.8 Éditeurs : Zed Remote, VS Code Remote

- **Zed** : l'UI est locale, et un serveur headless tourne sur l'hôte SSH. Zed ouvre **un ControlMaster SSH par
  projet** et y multiplexe le protocole, les terminaux et les tâches. Le binaire serveur est installé dans
  `~/.zed_server` **à la version exacte du client** (téléchargé par l'hôte, ou poussé par SSH avec
  `upload_binary_over_ssh`). Chaque connexion se lance en « proxy mode » : elle démarre le daemon s'il ne tourne
  pas, sinon elle s'y rattache. Il y a un `nickname` par hôte, et les réglages sont découpés en trois niveaux :
  local (UI), serveur (machine) et projet. [zed.dev/docs/remote-development](https://zed.dev/docs/remote-development)
- **VS Code Remote-SSH** : installe un VS Code Server sur l'hôte, qui doit correspondre à la version du client. Les
  extensions de workspace tournent à distance, celles d'UI en local, et le tout passe par le tunnel SSH.
  [code.visualstudio.com/docs/remote/ssh](https://code.visualstudio.com/docs/remote/ssh/),
  [vscode-server](https://code.visualstudio.com/docs/remote/vscode-server)

### 1.9 opencode, Vibe Kanban, Sculptor et les autres

- **opencode** : `opencode serve` lance un serveur HTTP headless en `127.0.0.1:4096` par défaut. Il expose une spec
  OpenAPI 3.1 sur `/doc` (le SDK en est généré), un flux SSE `/event` qui commence par `server.connected`, une
  découverte **mDNS** et une auth basic optionnelle (`OPENCODE_SERVER_PASSWORD`). La TUI n'est qu'un client.
  [opencode.ai/docs/server](https://opencode.ai/docs/server/)
- **Vibe Kanban** : un worktree par tâche, et un serveur « Cloud » auto-hébergeable (Postgres + ElectricSQL +
  Caddy), avec un relais/tunnel optionnel qui demande un certificat wildcard. Les worktrees distants s'ouvrent dans
  un IDE via Remote-SSH. [deploy-docker](https://vibekanban.com/docs/self-hosting/deploy-docker),
  [workspaces](https://github.com/bloopai/vibe-kanban/blob/main/docs/workspaces/index.mdx)
- **Sculptor (Imbue)** : un conteneur Docker par agent, et un « Pairing Mode » qui synchronise dans les deux sens
  le conteneur et le checkout local. [imbue.com/blog/sculptor-announce](https://imbue.com/blog/sculptor-announce)
- **Crystal** : déprécié au profit de Nimbalyst. [github.com/stravu/crystal](https://github.com/stravu/crystal)
- **Terragon** : service fermé le 9 février 2026, dont le code a été publié en snapshot open source. C'est une
  leçon sur le risque de dépendre d'un orchestrateur hébergé. [terragonlabs.com](https://www.terragonlabs.com/),
  [terragon-oss](https://github.com/terragon-labs/terragon-oss)
- **Coder Agents** : la boucle tourne dans le control plane, et les workspaces ne contiennent ni logiciel d'IA ni
  clé LLM. **Daytona** fournit des sandboxes programmables. Ils sont cités pour le contexte, sans impact direct sur
  Chef. [coder.com/docs/ai-coder/agents](https://coder.com/docs/ai-coder/agents),
  [daytona.io/docs](https://www.daytona.io/docs/en/sandboxes/)

---

## 2. Tableau comparatif

| Produit            | Modèle                     | Où tourne l'agent                       | Source de vérité du transcript | Transport / protocole                               | Multi-machines                             | Reprise / persistance                         | Auth                                           | Mobile & push                    | Isolation                     | Handoff de thread              |
| ------------------ | -------------------------- | --------------------------------------- | ------------------------------ | --------------------------------------------------- | ------------------------------------------ | --------------------------------------------- | ---------------------------------------------- | -------------------------------- | ----------------------------- | ------------------------------ |
| **Chef (RFC)**     | Fédéré self-hosted         | Daemon de l'environnement               | SQLite du daemon               | WS JSON (Effect), socket Unix, SSH puis TCP + token | Client agrège N daemons                    | Events durables + replay par séquence         | Perm. socket, puis token d'appareil            | Plus tard, direct + notifier     | Worktree                      | Non (NG2)                      |
| **T3 Code**        | Fédéré + relais optionnel  | Serveur de l'environnement              | Event log SQLite du serveur    | HTTP + WS, Effect RPC, capacités                    | Liste de routes par env., répartition auto | Supervisor partagé, cache offline, keep-alive | Appairage QR, scopes par RPC, DPoP, tickets WS | iOS/Android, push via T3 Connect | Worktree, checkpoints en refs | Handoff de contexte (provider) |
| **Capy**           | Hub cloud + devices        | VM Firecracker ou device appairé        | Cloud Capy                     | App ↔ cloud, device en sortant                      | Run on (cloud/device), Captains            | Thread en attente 24 h, checkpoint cloud      | Compte + device Personal/Shared                | Web mobile + notifs              | MicroVM, worktree sur device  | **Continue on** (Git complet)  |
| **Codex app**      | Local + SSH + cloud        | Hôte (app-server) ou conteneur          | Hôte                           | JSON-RPC (stdio, WS expérimental), lancé par SSH    | Hôtes SSH + relais mobile                  | Selon l'hôte                                  | SSH + compte ChatGPT, QR par paire             | iOS/Android via relais           | Worktree, conteneur cloud     | **Hand off** entre hôtes       |
| **Claude Code RC** | Hub Anthropic              | Machine locale                          | Anthropic (pendant le RC)      | HTTPS sortant, streaming                            | Liste de sessions sur claude.ai            | Reprise environ 4 h après arrêt               | Compte + Trusted Devices                       | App Claude, push                 | Worktree (`--spawn`)          | Teleport cloud → local         |
| **Cursor**         | Hub cloud, outils déportés | Boucle dans le cloud, outils sur worker | Cloud Cursor                   | HTTPS sortant long                                  | My Machines, Team Pools                    | Agents cloud persistants                      | Compte, clé service                            | iOS cache-first, Live Activities | VM ou machine perso           | Move to Cloud                  |
| **Happy**          | Relais E2E                 | Machine locale                          | Relais (chiffré) + machine     | WS pub/sub chiffré                                  | Plusieurs machines par compte              | File hors ligne sur le relais                 | Clés publiques, QR                             | App mobile, push chiffré         | Aucune (machine)              | Non                            |
| **Omnara**         | Control plane + daemon     | Machine (outils)                        | Postgres du control plane      | HTTPS + WS sortant                                  | Plusieurs machines                         | Migration en sandbox si offline               | Compte                                         | Web/mobile                       | Sandbox cloud                 | Vers le cloud                  |
| **Conductor**      | Local Mac + cloud          | Mac ou sandbox Vercel                   | Local, ou serveurs Conductor   | App ↔ sandbox                                       | Local ou cloud                             | Sandbox en veille 4 h, max 23 h 50            | Compte                                         | « Coming soon »                  | Worktree / sandbox            | Non vérifié                    |
| **Zed / VS Code**  | Client local + serveur SSH | (éditeur)                               | Hôte                           | SSH (ControlMaster)                                 | Un hôte par fenêtre                        | Daemon rattachable (proxy mode)               | SSH                                            | Non                              | Aucune                        | n/a                            |
| **opencode**       | Client/serveur             | Serveur                                 | Serveur                        | HTTP OpenAPI + SSE                                  | Un serveur par client                      | `attach`                                      | Basic auth optionnelle                         | Non                              | Aucune                        | Fork de session                |

---

## 3. Les idées à reprendre, classées par valeur / effort

Valeur : impact sur le scénario « je lance sur le VPS, je pars, je relis » puis sur le mobile. Effort : estimé par
rapport au code actuel décrit dans la RFC.

| #   | Idée                                                                                                                                                                                                                                                                           | Vu chez                          | Valeur                   | Effort                             | Pourquoi pour Chef                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- | ------------------------ | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 1   | **SSH géré de bout en bout** : on ajoute un alias de `~/.ssh/config`, l'app installe le daemon à la bonne version dans `~/.chef/runtime`, le démarre ou réutilise celui qui tourne, ouvre le forward, et n'arrête que ce qu'elle a lancé                                       | T3 Code, Codex, Zed, VS Code     | Très haute               | Moyen                              | Supprime toute installation manuelle sur le VPS. La RFC sépare packaging (6) et tunnel (5) : c'est la même feature   |
| 2   | **Capacités dans `hello`** (`capabilities: { … }`), le client s'adaptant à leur absence, plutôt qu'une règle de version                                                                                                                                                        | T3 Code                          | Haute                    | Faible                             | Les daemons distants vivront plusieurs releases du desktop (Q10)                                                     |
| 3   | **Scope déclaré par commande du protocole**, et un token d'appareil qui porte un ensemble de scopes                                                                                                                                                                            | T3 Code                          | Haute                    | Faible maintenant, élevé plus tard | Répond à la Q8. À câbler dès le `Command` union, avant le TCP                                                        |
| 4   | **Garder la machine éveillée tant qu'un Run tourne** (`powerSaveBlocker` / `caffeinate`, `systemd-inhibit`)                                                                                                                                                                    | Capy, Codex                      | Haute                    | Très faible                        | Le Mac à la maison comme environnement ne doit pas s'endormir en plein Run                                           |
| 5   | **Fetch de la base avant le worktree, activé par défaut**                                                                                                                                                                                                                      | Conductor, Capy                  | Haute                    | Faible                             | Répond à la Q6 : oui, par défaut                                                                                     |
| 6   | **Liste de routes par environnement** (`routes: [{ kind: local, ssh, direct, tailscale }]`), ordonnée et re-testée                                                                                                                                                             | T3 Code                          | Haute                    | Moyen                              | Mac maison : LAN à la maison, Tailscale au bureau. Sans ça, il faudrait deux « environnements » pour la même machine |
| 7   | **Supervisor de connexion unique et partagé** : backoff avec jitter plafonné à 5 min, sonde au retour au premier plan, santé du transport séparée de la fraîcheur des données, snapshot en cache marqué « périmé »                                                             | T3 Code                          | Haute                    | Moyen                              | Base commune desktop/mobile : à mettre dans un `packages/client-runtime` dès l'étape 4                               |
| 8   | **Événements dignes d'une notification** : `run-completed`, `run-failed`, `awaiting-approval`, `asked-question`, avec deep link, et suppression quand l'utilisateur est présent (focus, fichier de présence)                                                                   | Claude Code, T3 Code, Cursor     | Haute                    | Faible                             | Rend l'`activity_feed` (étape 12) utilisable tel quel pour ntfy, puis le mobile                                      |
| 9   | **Lien d'appairage / QR** avec le secret dans le fragment de l'URL, et des tickets WS courts                                                                                                                                                                                   | T3 Code, Codex, Happy            | Moyenne → haute (mobile) | Faible                             | Raffine l'étape 13 sans la complexifier                                                                              |
| 10  | **Handoff explicite « Continuer sur… »** : transfert de la branche, des commits non poussés et du travail non commité (bundle Git), refusé en plein merge ou rebase, nouveau Run avec un contexte budgété (messages intacts, pas un résumé), le tour en cours étant interrompu | Codex, Capy, T3 Code             | Haute                    | Élevé                              | Réalise vraiment « je pars du boulot, ça continue ailleurs ». Répond à la Q5                                         |
| 11  | **Settle automatique côté daemon** (PR fusionnée, inactivité de N jours), avec snooze et action de nettoyage du worktree                                                                                                                                                       | T3 Code                          | Moyenne                  | Moyen                              | Indispensable quand on a 3 environnements pleins de threads                                                          |
| 12  | **Répartition automatique des nouveaux threads** (préférence par environnement, CPU/RAM), choix stable une fois pris                                                                                                                                                           | T3 Code, Cursor (pools)          | Moyenne                  | Moyen                              | Simple surcouche de l'étape 8                                                                                        |
| 13  | **« Scanner un dossier »** : relier les clones existants d'un environnement à un Project par `remoteKey`                                                                                                                                                                       | Capy                             | Moyenne                  | Faible                             | Onboarding d'un Linux pro qui a déjà ses clones                                                                      |
| 14  | **Files-to-copy / `.worktreeinclude` + script de setup + plage de ports par worktree**                                                                                                                                                                                         | Conductor                        | Moyenne                  | Faible → moyen                     | Sur un VPS, `.env` et `node_modules` ne sont pas là                                                                  |
| 15  | **Launcher de mise à jour avec essai et rollback SQLite**                                                                                                                                                                                                                      | T3 Code, Omnara (self-update)    | Moyenne                  | Élevé                              | `chef-daemon self-update` (Q10), mais pas avant que le besoin soit réel                                              |
| 16  | **File d'attente vers un environnement hors ligne** (le prompt attend que le daemon revienne)                                                                                                                                                                                  | Capy (24 h), Happy (file relais) | Moyenne                  | Moyen                              | À faire côté client, avec les Drafts (Q4)                                                                            |
| 17  | **Desktop sans daemon local** (mode client pur)                                                                                                                                                                                                                                | T3 Code                          | Faible → moyenne         | Faible                             | Utile pour un laptop léger qui ne fait que piloter le VPS                                                            |
| 18  | **Serveur MCP sur le daemon** pour que des agents extérieurs pilotent les threads                                                                                                                                                                                              | T3 Code                          | Faible (pour l'instant)  | Moyen                              | Plus tard : un assistant comme Grok Bot pourrait lancer des threads                                                  |
| 19  | **Relais E2E à la Happy**, seulement si un relais devient nécessaire                                                                                                                                                                                                           | Happy                            | Faible en v1             | Élevé                              | Si NG5 tombe un jour, c'est le seul modèle compatible « pas de cloud qui lit le code »                               |

À ne **pas** reprendre :

- La boucle d'agent dans le cloud avec les outils sur la machine (Cursor, Omnara, Coder) : c'est l'inverse de la
  philosophie de Chef (pas de cloud, pas de compte).
- Le transcript stocké chez un tiers (Claude RC, Capy, Conductor Cloud) : ça contredit NG5.
- Les VM éphémères par thread comme cible v1 (Capy, Conductor Cloud) : elles coûtent cher et demandent un
  orchestrateur. La Q12 peut attendre.

---

## 4. Changements recommandés pour la RFC, étape par étape

Le cœur de la RFC est **conservé** : un daemon souverain par environnement, une fédération côté client, pas de
réplication, des credentials qui restent sur place, le replay par séquence et « un event live n'est jamais une
source ». T3 Code prouve que ce modèle tient en production. Les changements portent sur la forme du protocole, le
regroupement des étapes et deux non-goals.

### 4.1 Goals / non-goals

- **NG2 → à reformuler** : « pas de migration _live_ de session SDK », mais un **handoff explicite** est prévu
  (nouvelle étape 17). Codex et Capy montrent que c'est le cas d'usage central du scénario « je pars du boulot ».
- **NG5 → à garder pour la v1**, avec une note : push mobile et joignabilité hors tailnet exigent un relais (constat
  partagé par T3, Claude, Cursor et Happy). Si un relais vient un jour, il sera _broker / E2E_ (T3 Connect,
  Happy) et ne proxifiera pas en clair.
- **Nouveau goal G7** : un environnement distant doit pouvoir être ajouté depuis l'app avec un seul alias SSH,
  sans installation manuelle (référence : Codex, T3 Code, Zed).

### 4.2 Par étape du plan de migration (§9)

| Étape RFC                                                 | Changement recommandé                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Inspiré de                                                        |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| **1. `hello`**                                            | Ajouter `capabilities: Record<string, boolean \| number>` et `environmentId` stable dès le départ. Règle : le client ne déduit jamais une fonction de `daemonVersion`, il regarde les capacités. Garder `protocolVersion` majeure seulement pour les ruptures                                                                                                                                                                                                                                                                              | T3 Code (descripteur d'environnement)                             |
| **1 bis (nouvelle, petite)**                              | **Scopes par commande** : chaque membre de `Command` déclare `scope ∈ { read, operate, terminal, git, admin }`. La socket Unix reçoit `admin` implicitement, et le dispatcher vérifie avant chaque handler. Aucun impact visible en local                                                                                                                                                                                                                                                                                                  | T3 Code (`RpcAuthorization`)                                      |
| **2. Identité**                                           | `name` + `platform` + **`nickname` côté client** (libellé local à chaque appareil, comme Zed). Ajouter l'icône/couleur d'environnement, utile pour les badges de la sidebar                                                                                                                                                                                                                                                                                                                                                                | Zed, T3 Code (`environmentTheme`)                                 |
| **3. CLI**                                                | Ajouter `chef-daemon status --json`, `pair` (lien et QR) et `doctor` (vérifie `claude`, `gh`, `git`, la version de Node et l'accès réseau dans le **login shell non interactif**). C'est le piège n° 1 signalé par T3 Code et Codex                                                                                                                                                                                                                                                                                                        | T3 Code, Codex                                                    |
| **4. `EnvironmentPool`**                                  | Extraire la logique de connexion dans **`packages/client-runtime`** (pur, sans Electron) : supervisor unique par environnement, backoff avec jitter plafonné à 5 min, états séparés `transport` (connecting, connected, offline, incompatible, unauthorized) et `data` (fresh, stale, syncing). Le mobile la réutilisera                                                                                                                                                                                                                   | T3 Code (`connection-runtime.md`)                                 |
| **5 + 6 → fusionner en « Environnement SSH géré »**       | `environments.json` devient `{ id, nickname, routes: [{ kind: "local" \| "ssh" \| "direct", … }] }`. Pour `ssh` : on lit `~/.ssh/config`, on vérifie `~/.chef/runtime/<version>` sur l'hôte et on pousse le tarball si besoin (upload par SSH par défaut, l'hôte n'ayant pas forcément accès aux releases privées). Le daemon est lancé en « start or attach » (proxy mode à la Zed), puis on ouvre le forward de la socket Unix. On marque `launchedBy: <clientId>` pour ne jamais tuer un daemon qu'on n'a pas lancé                     | Zed, T3 Code, Codex                                               |
| **6 (reste)**                                             | `install-service` : garder systemd user + `enable-linger` et launchd. Ajouter `service.env` (déjà prévu sous le nom `daemon.env`, à aligner) et **un inhibiteur de veille pendant les Runs** (`systemd-inhibit` / `caffeinate -i`, ou `powerSaveBlocker` quand le desktop héberge le daemon)                                                                                                                                                                                                                                               | T3 Code, Capy, Codex                                              |
| **7. Renderer multi-env**                                 | Snapshot en cache par environnement, lisible hors ligne et marqué périmé. Garder montés les threads dont un Run est actif (pas de replay à l'ouverture)                                                                                                                                                                                                                                                                                                                                                                                    | T3 Code                                                           |
| **8. Dispatch**                                           | Ajouter une option « Auto » (préférences par environnement : préférer, normal, moins souvent, manuel ; plus CPU/RAM via une commande `environment-load`), avec un choix figé une fois fait. Ajouter « Scanner un dossier » pour relier les clones existants par `remoteKey`, et le mode de workspace (_nouveau worktree_, _worktree existant_, _checkout courant_)                                                                                                                                                                         | T3 Code, Capy                                                     |
| **9. Chemins daemon**                                     | Inchangé. Ajouter « cloner sur l'environnement » comme chemin par défaut quand on n'est pas en local                                                                                                                                                                                                                                                                                                                                                                                                                                       | Capy, Codex                                                       |
| **10. Abonnements**                                       | Inchangé, c'est le bon design (T3 Code fait pareil). Préciser que l'abonnement survit à la reconnexion : le client le renvoie sans que l'UI ait à le redemander                                                                                                                                                                                                                                                                                                                                                                            | T3 Code                                                           |
| **11. Sélection par appareil**                            | Inchangé. Généraliser la règle « préférences client côté client, défauts d'environnement côté daemon ». Une édition « tous les environnements » n'est qu'une écriture groupée, pas un réglage global synchronisé                                                                                                                                                                                                                                                                                                                           | T3 Code (Settings ownership)                                      |
| **12. `activity_feed`**                                   | Élargir `kind` à `asked-question`, `pr-merged` et `settled`. Ajouter un `deepLink` (`chef://env/<id>/thread/<id>`). Câbler tout de suite le **notifier ntfy** (§8 de la RFC) sur ce flux, avec une suppression par présence (le client desktop actif sur ce thread signale sa présence)                                                                                                                                                                                                                                                    | Claude Code, T3 Code                                              |
| **13. TCP + pairing**                                     | Lien d'appairage `chef://pair?env=<url>#<secret>` (secret dans le fragment) et QR. Échange contre un token d'appareil portant des **scopes** (étape 1 bis). Le token ne passe jamais dans l'URL du WS : on utilise `Authorization` ou un ticket court. Ajouter `chef-daemon serve --tailscale-serve` comme raccourci, sur le modèle de `t3 serve --tailscale-serve`                                                                                                                                                                        | T3 Code                                                           |
| **14. Rétention terminal**                                | Inchangé                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | n/a                                                               |
| **15. Terminal d'environnement**                          | Inchangé, c'est confirmé par la doc Claude RC (`claude mcp login --no-browser` depuis un terminal sur la machine)                                                                                                                                                                                                                                                                                                                                                                                                                          | Claude Code                                                       |
| **16. Fetch avant worktree**                              | **Activé par défaut**, désactivable par Repository. Ajouter « files to copy » (`.worktreeinclude`) et un script de setup par Project                                                                                                                                                                                                                                                                                                                                                                                                       | Conductor, Capy                                                   |
| **17 (nouvelle). Handoff « Continuer sur… »**             | Préconditions : pas de merge ou rebase en cours, et un Project du même `remoteKey` sur la cible. Le daemon source produit un **bundle Git** (commits non poussés + un commit technique du staged, de l'unstaged et de l'untracked de moins de 2 Mo, hors `.gitignore`), transféré par le client. La cible crée le worktree et démarre un nouveau Run avec un contexte budgété (derniers messages intacts + demande initiale + références vers le reste). Le thread source est marqué « transféré vers <env> ». Aucun push GitHub implicite | Capy (Continue on), Codex (Hand off), T3 Code (portable handoffs) |
| **18 (nouvelle, plus tard). Settle & snooze côté daemon** | Règles évaluées par le daemon sans client (PR fusionnée, N jours d'inactivité), action `runOnSettle` pour nettoyer le worktree, snooze qui réveille sur approbation ou échec                                                                                                                                                                                                                                                                                                                                                               | T3 Code                                                           |
| **19 (nouvelle, optionnelle). Self-update**               | Le launcher installe une version exacte, la lance en essai et fait un rollback SQLite en cas d'échec. À ne faire que si le décalage de versions (Q10) devient pénible                                                                                                                                                                                                                                                                                                                                                                      | T3 Code, Omnara                                                   |

### 4.3 Nouvel ordre proposé pour le scénario VPS

1 → 1 bis → 2 → 3 → 4 → **5+6 fusionnées (SSH géré)** → 16 (fetch par défaut, petit) → 7 → 8 → 12 (+ ntfy).

Le premier jalon utilisable devient : « j'ajoute `vps` depuis Settings > Environments, Chef installe et lance le
daemon, je dispatch un thread, je reçois une notif ntfy quand il a fini ». Le handoff (17) arrive juste après.

### 4.4 Questions ouvertes de la RFC : ce que le benchmark tranche

| Q                         | Réponse suggérée                                                                                                                                    | Source                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Q1 Terminologie           | **Environment** (même mot que T3 Code, défini de la même façon)                                                                                     | T3 Code (glossary)                                                    |
| Q3 Regroupement           | `remoteKey` suffit, mais **suivre `upstream` quand il existe** et afficher `origin` pour ne pas confondre fork et amont                             | T3 Code (`remote.md`)                                                 |
| Q4 Drafts                 | Côté client (comme T3 Code, qui efface les drafts avec l'environnement retiré), ce qui permet la file hors ligne                                    | T3 Code, Capy                                                         |
| Q5 Handoff                | Oui, en étape 17 (voir plus haut)                                                                                                                   | Codex, Capy                                                           |
| Q6 Fetch                  | Oui, par défaut                                                                                                                                     | Conductor, Capy                                                       |
| Q7 Approbation à distance | Pas de défaut forcé. Le **scope** du token décide (un token mobile sans `terminal` ni `admin`), et le mode « full access » reste un choix explicite | T3 Code (le défaut y est _Full access_, avec des scopes par appareil) |
| Q8 Portée par appareil    | Oui : des scopes par commande dès l'étape 1 bis                                                                                                     | T3 Code                                                               |
| Q10 Version skew          | Capacités + avertissement en v1, launcher de self-update plus tard                                                                                  | T3 Code, Zed (version exacte)                                         |

---

## 5. Points d'attention relevés en route

- **Login shell non interactif** : les CLI (`claude`, `gh`) doivent être dans le `PATH` de `sh -lc` sur l'hôte. La
  doc de T3 Code donne la commande de test `ssh host 'sh -lc "command -v claude codex"'`. C'est à intégrer dans
  `chef-daemon doctor`.
- **Loopback trompeur** : une adresse `127.0.0.1` annoncée par un hôte désigne une autre machine pour le client.
  Il ne faut jamais retomber silencieusement sur le loopback (T3 Code, `remote.md`).
- **Un credential par route** : un token appairé en HTTPS ne doit jamais être envoyé en HTTP clair sur une route
  apprise (T3 Code, `remote.md`).
- **Ne pas tuer ce qu'on n'a pas lancé** : la déconnexion SSH ne doit arrêter le daemon distant que s'il a été lancé
  par ce client (T3 Code, Zed).
- **La veille du Mac** : sans inhibiteur de veille, un Mac hôte capot fermé coupe tout (doc Codex : capot ouvert ou
  écran externe).
- **Les dialogs non-permission** doivent avoir une expiration avec action par défaut, sinon un Run reste bloqué
  quand personne n'est connecté (Claude Code, `dialogExpiry`).

---

## 6. Sources non vérifiées ou écartées

- **Warp** : non étudié faute de temps. Rien n'en est tiré.
- **Gitpod / Ona, Coder Tasks, Daytona** : seulement des extraits de recherche (Coder Tasks retiré à partir de la
  v2.37). Ils ne servent pas dans les recommandations.
- **Sculptor** : connu par le billet d'annonce et la recherche uniquement. Son statut actuel n'a pas été vérifié.
- **Nimbalyst** (successeur de Crystal) : ses fonctions (app iOS compagnon, kanban) ne sont connues que par des
  extraits de recherche.
- **Codex Cloud** : connu par des extraits de la doc (phase agent hors ligne par défaut), sans lecture complète.
- **Conductor** : l'app mobile est annoncée « coming soon » dans la FAQ, sans plus de détail. Je n'ai pas vérifié de
  fonction de handoff.
- **T3 Code** : les chiffres d'usage (« 500,000 devs ») et la disponibilité sur les stores viennent du README et du
  site, sans vérification indépendante.
- **Claude Code Remote Control avec les sessions SDK de Chef** : la compatibilité n'a pas été vérifiée.
