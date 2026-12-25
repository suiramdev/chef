# RFC 0001 — Environnements distants (daemon headless, multi-environnements)

> **Superseded by [RFC 0006: servers and organizations](./0006-servers-and-organizations.md).** Kept for history.

- Statut : brouillon, design uniquement (aucun code)
- Périmètre : `apps/daemon`, `apps/desktop/src/main`, `packages/protocol`, `packages/database`, `packages/domain`
- Hors périmètre : `docs/agents/*.md` (figés, non modifiés par ce travail). L'agnosticisme vis-à-vis du moteur
  d'agent (Claude, Codex…) est traité par la RFC 0002 (orchestrateur multi-moteurs).
- Annexe : [benchmark des produits comparables](./0001-remote-environments-benchmark.md) (T3 Code, Capy, Codex,
  Claude Code, Cursor, Conductor, Zed…), dont les recommandations sont intégrées ici.

> Note de méthode : tout ce qui est décrit dans « État actuel » vient de la lecture du code de cette branche.
> Je n'ai pas pu lire la spec initiale (issue #1 de `Romariin/chef`, ex-`chef-new`) pendant ce travail. Les rapprochements
> avec elle restent donc à faire. Quand un point est incertain, il est marqué **(à vérifier)**.

---

## 1. Contexte & besoin

Aujourd'hui, Chef est une app strictement locale. Chaque machine (le Mac à la maison, le Linux au travail) a son
propre daemon, sa propre base SQLite, ses propres worktrees et ses propres comptes agent. Rien n'est partagé
entre elles. Le propriétaire veut :

1. **Plusieurs environnements actifs en même temps**, par exemple Mac, Linux pro et un VPS, tous visibles depuis un
   même client.
2. **Choisir l'environnement d'un Thread** : il lance un Thread sur le VPS, ferme son laptop, le Run continue, puis il
   reprend la revue (transcript, diff, terminal, PR) depuis une autre machine.
3. **Plus tard, un client mobile** pour envoyer des prompts, démarrer des Threads, répondre aux approbations et suivre
   l'avancement.

### Goals

- G1 — Un daemon **headless et autonome**, lançable sans Electron sur macOS, Linux et un VPS, et supervisable
  (systemd/launchd/Docker).
- G2 — Un client desktop connecté à **N environnements en même temps**, avec une liste unifiée de Projects et
  de Threads, chacun marqué par son environnement.
- G3 — **Dispatch** : au démarrage d'une conversation, on choisit l'environnement qui va posséder le Thread.
- G4 — **Attache tardive** : un client qui se (re)connecte des heures après retrouve le transcript complet,
  l'état du Run, les approbations en attente et l'historique des terminaux.
- G5 — Une **sécurité** adaptée à un daemon joignable par le réseau : authentification par appareil, chiffrement,
  révocation.
- G6 — Un protocole réutilisable tel quel par un futur client mobile.
- G7 — **Ajouter un environnement distant depuis l'app avec un seul alias SSH**, sans installation manuelle sur
  l'hôte : l'app installe, lance et met à jour le daemon elle-même (comme Codex, T3 Code, Zed et VS Code).

### Non-goals (v1)

- NG1 — **Pas de réplication de données** entre environnements : pas de CRDT, pas de SQLite synchronisé, pas de
  Project « partagé » entre deux daemons.
- NG2 — **Pas de migration _live_ de session** : on ne déplace ni un Run en cours ni la session SDK Claude, qui
  vivent sur une machine (voir §2.4). En revanche, un **handoff explicite** « Continuer sur… » est prévu : il
  transfère l'état Git et un contexte de conversation, puis démarre un nouveau Run sur la cible (§3.5, étape 17).
- NG3 — **Pas de synchronisation des credentials** (Claude, `gh`, clés SSH). Chaque environnement s'authentifie de
  son côté.
- NG4 — Pas de multi-utilisateur ni de RBAC : il y a un seul propriétaire, avec plusieurs appareils.
- NG5 — Pas de relais cloud hébergé par Chef en v1 (voir §8 pour le mobile). Les push mobiles natifs et la
  joignabilité hors tailnet en exigeront un. S'il vient un jour, ce sera un broker **chiffré de bout en bout** (modèle
  Happy) ou un tunnel non proxifiant (modèle T3 Connect), jamais un proxy qui voit le trafic en clair.

---

## 2. État actuel

### 2.1 Comment le desktop trouve et lance le daemon

Tout se passe dans `apps/desktop/src/main/index.ts` :

- `dataDirectory()` vaut `CHEF_DATA_DIR` s'il est défini, sinon `app.getPath("userData")` en mode packagé, sinon
  `<repo>/.chef-dev` en dev.
- `connectOnce()` ouvre un WebSocket `ws://localhost/` sur la **socket Unix** `<dataDir>/daemon.sock` (via
  `createConnection` de `node:net`, avec un `handshakeTimeout` de 1500 ms).
- `ensureConnected()` commence par appeler `stopStaleDaemon()`. En dev seulement, cette fonction compare le mtime de
  `daemon.lock` à celui de `daemon/dist/index.js` et envoie SIGTERM au PID du lock si le daemon écoute. Ensuite :
  `connectOnce()`, et en cas d'échec `startDaemon()` puis des retries toutes les 150 ms pendant 8 s.
- `startDaemon()` fait `spawn(CHEF_NODE_EXECUTABLE || "node", [daemonEntry()], { detached: true, stdio: "ignore",
env: { ...process.env, CHEF_DATA_DIR } })` puis `unref()`. Le daemon tourne sur le **Node système** (hors ASAR) :
  `daemonEntry()` pointe vers `process.resourcesPath/dist/index.js` en mode packagé (copié par
  `apps/desktop/tooling/package.mjs`, `extraResource`).
- Le daemon **survit à la fermeture de la fenêtre**. C'est couvert par
  `apps/desktop/tests/bootstrap.e2e.ts` (« packaged local daemon survives desktop close and keeps machine
  identity »).
- Il n'y a **pas de boucle de reconnexion** dans main. Après une perte de connexion, `disconnect()` rejette les
  requêtes en attente et publie `chef:connection-changed`. La reconnexion n'a lieu qu'à la requête suivante, qui
  passe par `ensureConnected()`.
- `requestDaemon()` corrèle les réponses par `id` (`randomUUID()`), avec un timeout par type de commande (10 s par
  défaut, jusqu'à 200 s pour `update-harness`). En cas de timeout, la socket est terminée.
- Le renderer passe par le preload (`apps/desktop/src/preload/index.ts`, `window.chef.request`,
  `onSnapshotChange`, `onConversationEvent`, `onTerminalEvent`, `onAgentAccountLogin`, `onConnectionChange`).
  Le canal est **unique** : on suppose un seul daemon.
- `chef:choose-directory` ouvre un `dialog.showOpenDialog` natif **sur la machine cliente**. Ce chemin sert ensuite
  à `RepositorySource { type: "local", path }` (`RepositoryPicker.tsx`, `RelocateRepositoryDialog.tsx`).

Côté daemon (`apps/daemon/src/index.ts`, `start` / `serve`) :

- `dataDir` vaut `CHEF_DATA_DIR`, sinon `~/.chef`. `projectsDir` vaut `CHEF_PROJECTS_DIR`, sinon
  `~/.chef/projects`. Le desktop ne fixe que `CHEF_DATA_DIR`. Conséquence : un daemon lancé à la main sans
  variable utilise **un autre dataDir** que celui de l'app packagée.
- Le daemon applique `umask 077` et passe `dataDir` en `0700`. `acquireLock(daemon.lock)` (PID, `O_EXCL`) fait que
  si un autre daemon vivant tient le lock, le process **sort silencieusement**.
- `recoverSocket()` supprime une socket morte. Le daemon fait ensuite `listen(server, socketPath)` puis
  `chmod 0600`. **La seule authentification est donc la permission du fichier socket.** Il n'y a ni TCP, ni token,
  ni vérification d'`Origin`.
- Au démarrage, le daemon appelle `interruptTerminalSessions()` et `interruptConversationRuns()`. Les Runs et PTY
  qui étaient actifs au moment de l'arrêt sont marqués `interrupted`, avec le message « Send a follow-up to resume ».
- Les logs passent par evlog (`initLogger({ env: { service: "chef-daemon" } })`). Comme le desktop lance le daemon
  avec `stdio: "ignore"`, **ces logs sont perdus** quand c'est lui qui le lance.
- Le daemon s'arrête proprement sur SIGINT/SIGTERM (`Scope.close` : terminals, conversations, logins, etc.).

### 2.2 Protocole

`packages/protocol/src/index.ts`, schémas Effect, JSON texte sur WebSocket (les messages binaires sont refusés) :

- Requête : `Request = { id: string, command: Command }`. `Command` est l'union de `SnapshotCommand`,
  `SkillCommand`, `CreateProjectCommand`, `ConversationCommand`, `AgentAccountLoginCommand`, `TerminalCommand`
  et d'une trentaine de commandes ad hoc (`workspace-changes`, `create-pull-request`, `forge-items`,
  `stage-attachment`…).
- Réponses corrélées (`Reply`) : `snapshot`, `conversation-state`, `terminal-replay`, `error { message, field?,
sourceIndex? }`, etc.
- **Push non corrélés** (sans `id`) : `snapshot-changed { snapshot }`, `conversation-event { event }`,
  `terminal-event { event }`, `agent-account-login-changed { login }`.
- **Il n'y a pas d'abonnement.** `broadcast()` envoie chaque push à **tous** les clients. Un client dont le
  `bufferedAmount` dépasse 8 MiB est terminé.
- `Snapshot` contient tout l'état « liste » : `machine`, `projects` (avec `image` en data-URL, jusqu'à 192 KiB
  chacune), `agentAccounts`, `threads`, `sessions`, `drafts`, `activity`, `lastProjectId/lastThreadId`,
  `projectsDirectory`, `disabledForgeHosts`, `agentAccountSettings`, `rephraseSettings`. Il est renvoyé **en
  entier** après chaque mutation, sans numéro de révision.
- Il n'y a **ni handshake, ni version de protocole, ni capacités**.
- `maxPayload = requestPayloadLimit` (≈ 20 MiB × 4/3 + 64 KiB, à cause des pièces jointes en base64).

Replay existant, déjà adapté à une attache tardive :

- Conversations : `ConversationEvent` porte `{ threadId, runId, sequence ≥ 1, createdAt }`. La commande
  `{ type: "conversation", threadId, after }` renvoie `conversation-state { thread, events (≤ 128), cursor,
watermark }` (`Database.conversationReplay`). Le renderer (`pages/thread/model/use-conversation.ts`) pagine
  jusqu'au `watermark`, déduplique par `sequence`, met en tampon les events live hors ordre et rejoue à chaque
  `connected`.
- Terminaux : `attach-terminal { sessionId, after, through? }` renvoie `terminal-replay { session, events (≤ 256),
cursor, watermark }` (`Database.terminalReplay`). Le renderer (`pages/thread/model/terminal-stream.ts`) vérifie
  aussi `executionId`.
- Ordre persistance/publication : `ConversationManager.emit()` fait `appendConversationEvent` **puis**
  `publish`, et `TerminalManager.persist()` fait `appendTerminalEvent` **puis** `publish`. Tout event publié est
  donc déjà durable.

### 2.3 Où vit l'état

Base `<dataDir>/chef.sqlite` (`0600`), ouverte par `openDatabase()` dans `packages/database/src/index.ts`. Les
migrations sont idempotentes (`CREATE TABLE IF NOT EXISTS`, `PRAGMA table_info`, `PRAGMA user_version` jusqu'à 4)
et tournent dans une transaction avec `foreign_key_check`. Tables :

| Table                                                                                     | Contenu                                                                                                    |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `machine`                                                                                 | singleton `{ id }`, UUID aléatoire créé au premier lancement                                               |
| `projects`, `repositories`                                                                | `repository_path`, `git_directory` **absolus**, `remote_url`, `base_branch`                                |
| `threads`, `thread_workspaces`                                                            | `mode`, `harness_session_id`, `harness_session_cwd`, `layout_json`, `workspace_path` absolu                |
| `conversation_runs`, `conversation_events`                                                | `PRIMARY KEY (thread_id, sequence)`, un seul run racine actif par thread (index `conversation_active_run`) |
| `attachments`                                                                             | métadonnées (les octets sont dans des fichiers)                                                            |
| `sessions`, `terminal_events`, `diff_sessions`                                            | PTY et sortie complète, **sans rétention** (supprimée seulement avec le thread ou le project)              |
| `agent_accounts`, `agent_account_settings`, `agent_account_models`                        | profils, `config_directory` absolu, `binary_path`                                                          |
| `navigation`                                                                              | singleton `project_id`, `thread_id` (dernière sélection)                                                   |
| `drafts`, `rephrase_settings`, `rephrase_usage`, `approval_rules`, `disabled_forge_hosts` | réglages et données par daemon                                                                             |

Fichiers sous `dataDir` : `daemon.sock`, `daemon.lock`, `worktrees/<threadId>/<repo>`,
`conversations/<threadId>` (cwd du SDK), `attachments/<id>/`, `thread-mentions/<threadId>/`,
`agent-accounts/<id>/{,anthropic/}`, plus des scratch dirs `rephrase/`, `draft-assistant/`, `commit-message/`.
Les clones vont dans `projectsDir/<projectFolderName>`.

### 2.4 Ce qui est lié à la machine

- **Chemins absolus** : `Repository.repositoryPath`, `ThreadWorkspace.workspacePath`, `AgentAccount.configDirectory`,
  `AgentAccountSettings.binaryPath`. Les vérifications `realpath(x) === x` (terminals, conversations,
  `refresh-thread`) rejettent tout chemin déplacé.
- **Worktrees** : `withWorktree()` (`apps/daemon/src/threads.ts`) fait `git worktree add` depuis la branche
  **locale** `refs/heads/<base>` (ou `HEAD`), sans `fetch` préalable. Sur un VPS, la branche de base peut donc être
  en retard sur `origin`.
- **Terminaux** : `TerminalManager.openTerminal()` lance `$SHELL -i` dans le workspace avec l'environnement
  **du process daemon**. `open-terminal` exige un `threadId` et un workspace : il n'existe pas de terminal « machine ».
- **Comptes agent** (`apps/daemon/src/agent-accounts.ts`) :
  - Compte par défaut (`config_directory IS NULL`) : il hérite de `process.env` du daemon (donc
    `~/.claude`, `ANTHROPIC_API_KEY`, etc.).
  - Comptes additionnels (Claude uniquement) : ils vivent dans `<dataDir>/agent-accounts/<id>`. `environment()`
    retire les variables listées dans `inheritedClaudeSources` et injecte `CLAUDE_CONFIG_DIR` et
    `ANTHROPIC_CONFIG_DIR`. `resolve()` exige `authKind === "subscription"`.
  - Le binaire est découvert par `discoverHarness()` (`harnesses.ts`) via `PATH` plus des répertoires usuels
    (`~/.local/bin`, `/opt/homebrew/bin`…).
  - **Le stockage des credentials par Claude Code lui-même** (Keychain macOS ou fichier sous le config dir) n'est
    pas géré par Chef **(à vérifier par OS)**.
- **Login agent** (`agent-account-login.ts`) : le daemon lance `claude auth login --claudeai`, capture la première URL
  `https://` de stdout/stderr, la pousse via `agent-account-login-changed`, puis reçoit le code via
  `submit-agent-account-login-code` (écrit sur stdin). **Ce flux ne dépend pas de la machine cliente**, il marche
  déjà à distance.
- **Session SDK** : `claude.ts` passe `cwd = <dataDir>/conversations/<threadId>`, `additionalDirectories` (les
  workspaces) et `resume = harness_session_id`. Le transcript natif du SDK vit dans le config dir Claude de **cette**
  machine. C'est la raison principale de NG2.
- **Forges** : `gh`, `glab`, `tea` et `fj` sont appelés en CLI avec leur propre auth (`tools.ts`, `pull-requests.ts`,
  `forge-items.ts`). En cas d'échec, Chef affiche « Sign in with gh auth login --hostname … », et `ForgesSettings.tsx`
  donne la commande à taper. Git tourne avec `GIT_TERMINAL_PROMPT=0` et `GH_PROMPT_DISABLED=1`
  (`projects.ts:gitEnvironment`), donc sans prompt interactif.
- **Approbations** : `approval-requested` est persisté, mais la promesse en attente vit en mémoire
  (`LiveRun.approvals`). Il n'y a **aucun timeout**, donc un Run peut attendre une approbation indéfiniment tant que
  le daemon vit. Si le daemon redémarre, le Run passe en `interrupted`.

### 2.5 L'entité `Machine` existante

`packages/domain/src/index.ts` : `Machine = Schema.Struct({ id: Schema.String })`. La table `machine` est un singleton
initialisé par `INSERT OR IGNORE … randomUUID()`. L'id est exposé dans `Snapshot.machine` et affiché dans
`pages/settings/ui/GeneralSettings.tsx` (« Chef runs on this computer. Your projects and threads stay here. »). **Il
n'y a ni nom, ni plateforme, ni version, et aucune référence `machine_id` dans les autres tables.** On a donc
l'amorce d'une identité d'environnement stable, mais rien de plus.

---

## 3. Architecture cible

### 3.1 Principe : fédération côté client, chaque daemon est souverain

```text
           ┌──────── Desktop (Mac) ────────┐        ┌─ Mobile (plus tard) ─┐
           │ renderer ─ preload ─ main      │        │  client-runtime      │
           │  EnvironmentPool · routes      │        └──────────┬───────────┘
           └───┬──────────────┬─────────────┘                   │
         unix socket   ssh -L (géré) / wss+token           wss+token
               │              │                                 │
        ┌──────▼─────┐  ┌─────▼──────┐  ┌──────────────┐        │
        │ daemon Mac │  │ daemon VPS │  │ daemon Linux │◄───────┘
        │ SQLite A   │  │ SQLite B   │  │ SQLite C     │
        └────────────┘  └────────────┘  └──────────────┘
```

- **Un Environnement est un daemon**, identifié par `machine.id`. Chaque daemon reste l'autorité unique sur ses
  Projects, Threads, Runs, Sessions et fichiers, comme aujourd'hui (« The daemon is authoritative and outlives the
  window »).
- **Le client agrège.** Le main desktop maintient un `EnvironmentPool` de N connexions. Il préfixe chaque push par
  `environmentId` et route chaque requête vers le bon daemon. Le renderer manipule des clés composites
  `(environmentId, threadId)`.
- **Pas de hub, pas de daemon « maître » en v1.** Ce choix évite un point de défaillance unique et tout protocole de
  réplication, et il laisse le code daemon quasi inchangé. En contrepartie, l'agrégation (liste unifiée, coûts
  cumulés) se fait côté client.
- **Le daemon local devient un environnement comme un autre** (route `local`). Le comportement
  spawn-on-demand actuel est conservé pour lui seul.
- **L'identité ne dépend pas de la route.** Un environnement garde son `environmentId` quelle que soit la façon de
  le joindre. Le client stocke une liste ordonnée de routes par environnement (`local`, `ssh`, `direct`), et non un
  transport unique (§4, recommandation 2).
- **Les droits sont portés par chaque commande**, pas par la connexion : chaque commande déclare un scope, et une
  connexion n'a que les scopes de son credential (§4, recommandation 3).

### 3.2 Ownership

- **Project** : il appartient à un environnement. Ses Repositories sont des checkouts **sur ce disque**. Le « même
  repo » sur deux environnements donne deux Projects distincts. Le client peut les regrouper visuellement grâce à
  `remoteKey(remoteUrl)` (déjà dans `@chef/domain`), sans lien côté serveur. La clé suit le remote `upstream`
  quand il existe, et l'UI affiche `origin` pour qu'un fork ne se confonde pas avec son amont (Q3 tranchée). Le
  regroupement ne route jamais de travail.
- **Thread** : il appartient à l'environnement de son Project, qu'il ne quitte jamais (NG2). `threadId` est un UUID,
  donc pratiquement unique globalement, mais la clé client reste composite pour ne pas dépendre de cette propriété.
- **Run / Session** : ils appartiennent au daemon qui exécute le process. Le Run continue sans aucun client connecté,
  ce qui est déjà le cas en local.

### 3.3 Dispatcher un Thread

Aucune commande nouvelle n'est nécessaire côté daemon : **dispatcher = envoyer `start-conversation` au daemon
choisi**, avec un `projectId` de ce daemon. Le travail se fait côté client :

1. Le composer « New thread » affiche un sélecteur d'environnement, qui vaut par défaut celui du Project courant.
   Pour lancer « le même repo, mais sur le VPS », le client cherche dans le snapshot du VPS un Project dont un
   Repository a la même `remoteKey`. Une option **Auto** choisit l'environnement parmi ceux qui ont un Project
   correspondant. Elle se fonde sur une préférence par environnement (préférer, normal, moins souvent, manuel
   seulement, stockée côté client) et sur la charge remontée par `environment-load` (CPU, RAM, Runs actifs). Le
   choix est figé une fois fait : un Thread existant ne bouge jamais tout seul. Le composer propose aussi le mode de
   workspace (_nouveau worktree_, par défaut, _worktree existant_ ou _checkout courant_).
2. Si aucun Project ne correspond, le client propose de le créer sur l'environnement cible via
   `create-project { sources: [{ type: "clone", url }] }`. Le clonage est fait par le daemon distant dans son
   `projectsDir`. Pour un environnement qui a déjà ses clones (le Linux du travail, par exemple), l'action
   « Importer les clones existants » parcourt un dossier de l'environnement et relie chaque dépôt trouvé par
   `remoteKey`, sans recloner.
3. Les `agentAccountId`, `model` et `effort` sont choisis **dans le snapshot de l'environnement cible**, puisque les
   comptes sont propres à chaque environnement.
4. Les pièces jointes sont stagées sur le daemon cible (`stage-attachment` transporte déjà les octets en base64), ce
   qui marche à distance sans changement.
5. Les Drafts passent côté client (Q4 tranchée, étape 13). Un Draft n'est donc rattaché à un environnement qu'au
   moment du dispatch. On peut l'écrire hors ligne et le lancer sur n'importe quel environnement, et il sert de file
   d'attente quand l'environnement cible est hors ligne.

Les commandes qui supposent un chemin client doivent être adaptées pour les environnements distants :
`RepositorySource { type: "local" }` et `relocate-repository` reçoivent un chemin **du daemon**, alors que le
dialog natif est celui du client. Pour un environnement non local, il faudra un sélecteur de chemin servi par le
daemon (nouvelle commande `list-directory`), ou n'autoriser que `clone`.

### 3.4 Ce qui est synchronisé et ce qui reste local

| État                                                                                     | Lieu physique                      | Source de vérité                                   | Partagé entre environnements ?                                      |
| ---------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------- |
| Liste des environnements, routes, `nickname`, préférences de placement, token d'appareil | client (`userData`, `safeStorage`) | client                                             | non, propre à chaque appareil                                       |
| Identité d'environnement (`machine.id`, futur `name`)                                    | `machine`                          | daemon                                             | non                                                                 |
| Projects, Repositories (chemins absolus)                                                 | SQLite de l'environnement          | daemon                                             | non (regroupement client par `remoteKey`)                           |
| Threads, workspaces, layout (`layout_json`)                                              | SQLite + `worktrees/`              | daemon propriétaire                                | non                                                                 |
| Runs, `conversation_events`, approbations en attente                                     | SQLite + mémoire                   | daemon propriétaire                                | non                                                                 |
| Sessions terminal et `terminal_events`                                                   | SQLite + PTY                       | daemon propriétaire                                | non                                                                 |
| Attachments, thread-mentions                                                             | `dataDir`                          | daemon propriétaire                                | non                                                                 |
| Drafts                                                                                   | SQLite (aujourd'hui)               | **à déplacer côté client** (Q4 tranchée, étape 13) | non (propre à chaque appareil)                                      |
| Sélection `navigation` (`lastProjectId/ThreadId`)                                        | SQLite (aujourd'hui)               | **à déplacer côté client**                         | non (propre à chaque appareil)                                      |
| Comptes agent, settings, modèles                                                         | SQLite + `agent-accounts/`         | daemon                                             | non, jamais les tokens                                              |
| Credentials Claude, `gh`/`glab`/`tea`/`fj`, clés SSH, helpers git                        | OS de l'environnement              | OS de l'environnement                              | non (NG3)                                                           |
| Transcript natif SDK (`harness_session_id`)                                              | config dir Claude                  | environnement                                      | non (empêche la migration)                                          |
| `approval_rules`, `rephrase_settings`, `disabled_forge_hosts`                            | SQLite                             | daemon                                             | non (une synchro optionnelle de préférences pourra venir plus tard) |
| Thème, zoom, onglets UI                                                                  | renderer                           | client                                             | non                                                                 |

Point d'attention : `select-project` et `select-thread` écrivent la sélection **dans le daemon**. Avec deux clients
connectés au même daemon (desktop et mobile), chacun écraserait la sélection de l'autre. Il faut donc déplacer la
sélection côté client, ou la scoper par appareil (étape 13).

### 3.5 Handoff « Continuer sur… »

Un Thread ne migre pas (NG2), mais on peut **le continuer ailleurs** de façon explicite. Codex (« Hand off ») et
Capy (« Continue on ») font la même chose (voir le [benchmark](./0001-remote-environments-benchmark.md)).

1. **Préconditions** :
   - la cible a un Project avec la même `remoteKey`, que le client peut proposer de cloner ;
   - aucun merge ni rebase n'est en cours dans le worktree source.
2. **Interruption** : si un Run est actif, il est interrompu avant le transfert.
3. **État Git** : le daemon source produit un **bundle Git** qui contient la branche du Thread, ses commits non
   poussés, et un commit technique qui capture le staged, l'unstaged et l'untracked. Ce dernier exclut le
   `.gitignore` et les fichiers non suivis de plus de 2 Mo. Le client transfère le bundle d'un daemon à l'autre.
   **Aucun push vers la forge** n'est fait implicitement.
4. **Contexte** : le daemon source joint un contexte de conversation **budgété**. Il contient la demande initiale
   et les derniers messages utilisateur et assistant **intacts**, sans résumé généré, plus des références vers le
   reste du transcript. C'est le principe des « portable handoffs » de T3 Code.
5. **Reprise** : la cible crée un worktree depuis le bundle, restaure les changements non commités dans leur état,
   crée un Thread lié au Thread source et démarre un nouveau Run avec ce contexte et une note qui décrit ce qui a
   bougé.
6. **Source** : le Thread source est marqué « continué sur <environnement> », en lecture seule par défaut. Son
   transcript reste sur la source.

Ce qui ne bouge pas : les processus (dev servers, watchers), les fichiers ignorés et la session SDK native.

---

## 4. Transport & sécurité

Menace principale : avec un daemon joignable par le réseau, quiconque atteint le port peut **exécuter du code
arbitraire** (`terminal-input`, Runs en `approvalMode: "auto"`, `workspace-git`) avec les droits de l'utilisateur et
ses credentials. Le niveau de sécurité attendu est donc celui d'un accès SSH.

| Option                                                              | Pour                                                                                                                                                                                          | Contre                                                                                                                                                                         |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A. TLS + bearer token** (daemon en `wss://` sur TCP)              | Aucune dépendance, marche partout, compatible mobile                                                                                                                                          | Certificats à gérer (auto-signé + pinning, ou ACME), port exposé à Internet, rate limiting et rotation à implémenter, **toute la surface d'auth est neuve**                    |
| **B. Tunnel SSH** (`ssh -N -L local.sock:~/.chef/daemon.sock host`) | Aucune surface nouvelle dans le daemon (il reste en socket Unix `0600`), réutilise `~/.ssh/config`, l'agent et les clés existantes, idéal pour un VPS                                         | Il faut un sshd joignable (le Mac derrière une box n'est pas joignable sans NAT/port-forward), pas de solution pour le mobile, le cycle de vie du tunnel est à gérer dans main |
| **C. Overlay type Tailscale / WireGuard**                           | Traverse le NAT (Mac maison ↔ Linux pro ↔ téléphone), chiffrement et identité de nœud, `tailscale serve` peut terminer TLS avec un vrai certificat `*.ts.net` devant un daemon en `127.0.0.1` | Dépendance tierce (ou Headscale), l'identité tailnet seule est trop large (tout appareil du tailnet, y compris partagé), il faut quand même une auth applicative               |
| **D. Device pairing** (code ou QR, token par appareil)              | Révocation par appareil, bonne UX, indispensable pour le mobile, indépendant du réseau                                                                                                        | Ne règle pas la joignabilité, un peu de crypto et de stockage (table `devices`) à écrire                                                                                       |

### Recommandation

1. **V1 : tunnel SSH (B) pour le desktop, sous forme d'« environnement SSH géré ».** Le daemon distant ne change pas
   de modèle de sécurité. L'utilisateur choisit un alias de `~/.ssh/config`. Le main desktop installe le daemon sur
   l'hôte si besoin (§7.2), le démarre ou se rattache à celui qui tourne, puis lance le `ssh` système (`-N -o
ExitOnForwardFailure=yes -o BatchMode=yes -o ServerAliveInterval=15 -L <userData>/tunnels/<envId>.sock:<remote
dataDir>/daemon.sock <host>`). Il se connecte enfin à la socket locale avec le code `connectOnce()` existant.
   C'est le chemin le plus court vers le scénario VPS, et le même que celui de Codex, T3 Code, Zed et VS Code
   ([benchmark §1](./0001-remote-environments-benchmark.md)).
2. **Plusieurs routes par environnement.** Une machine se joint de plusieurs façons : LAN à la maison, Tailscale au
   bureau, SSH depuis partout. Le registre client stocke donc une **liste ordonnée de routes** par environnement, et
   non un transport unique. Le client prend la première route qui répond **et** qui s'identifie avec le bon
   `environmentId`, puis re-teste périodiquement les routes mieux classées. Deux règles s'appliquent :
   - on ne retombe jamais silencieusement sur une adresse loopback annoncée par l'hôte ;
   - un token appairé en HTTPS n'est jamais envoyé sur une route en clair.

   C'est le modèle de T3 Code ([benchmark §1.1](./0001-remote-environments-benchmark.md)).

3. **Permissions par commande, dès le protocole v1.** Chaque membre de l'union `Command` déclare un scope requis
   (`read`, `operate`, `terminal`, `git` ou `admin`). Le dispatcher du daemon le vérifie avant chaque handler. La
   socket Unix, qu'elle soit locale ou forwardée par SSH, reçoit implicitement `admin`. Une connexion TCP n'a que
   les scopes de son token d'appareil. L'authentification d'une socket n'autorise donc pas toutes les commandes
   (Q8 tranchée).
4. **V2 : listener TCP opt-in + pairing (D), toujours combinés.** Le daemon expose `--listen 127.0.0.1:<port>`
   (loopback par défaut, une autre adresse seulement si on la donne explicitement). Toute connexion TCP exige un
   **token d'appareil** (`Authorization: Bearer` à l'upgrade HTTP, ou un ticket WebSocket court, comparé à un hash
   stocké en base) et un **`Origin` absent ou allow-listé**, ce qui protège contre le DNS rebinding depuis un
   navigateur. Le token ne passe jamais dans l'URL du WebSocket. La socket Unix reste sans token, puisque la
   permission du fichier fait office de preuve.
5. **Réseau recommandé pour la V2 : Tailscale (C) avec `tailscale serve`** devant le loopback. On obtient TLS et la
   traversée de NAT sans gérer de certificat. Le raccourci `chef-daemon serve --tailscale-serve` configure le
   mapping. Le daemon ne termine jamais TLS lui-même en v2. **Exposer le port brut sur Internet est déconseillé et
   non supporté.**
6. **Pairing par lien ou QR code.** `chef-daemon pair --name "iPhone" [--scopes read,operate]` affiche un lien
   `chef://pair?env=<url>#<secret>` et son QR code. Le secret à usage unique (TTL de 5 min) est **dans le
   fragment**, pour ne jamais partir dans une requête vers un tiers. Le client l'échange via `pair-device` contre un
   token aléatoire de 256 bits portant les scopes délégués (un échange peut restreindre les scopes, jamais les
   élargir). Le token est stocké côté desktop via `safeStorage`/Keychain. Il existe aussi `list-devices` et
   `revoke-device`, et un appareil révoqué est déconnecté immédiatement.

---

## 5. Reconnexion & replay

L'existant couvre déjà l'essentiel de G4 : les events sont durables avant d'être publiés, ils ont des séquences
denses par thread et par session, et le replay paginé passe par `after`/`watermark`. Il manque :

1. **Un handshake `hello`** (première commande obligatoire) :
   `{ protocolVersion, client: { kind, version } }` → `{ protocolVersion, daemonVersion, environmentId, machine: {
id, name, platform }, capabilities: Record<string, boolean | number>, managed, scopes }`. Le client refuse une
   version **majeure** incompatible. Pour tout le reste, il regarde les **capacités** et s'adapte à leur absence :
   il ne déduit jamais une fonction de `daemonVersion`. Un daemon distant vivra plusieurs releases du desktop, et
   sans ça, N daemons de versions différentes seraient ingérables (Q10 tranchée).
2. **Un runtime de connexion partagé, `packages/client-runtime`** (pur, sans Electron, réutilisable par le mobile).
   Il fournit un _supervisor_ unique par environnement, avec un backoff exponentiel à jitter plafonné à 5 min,
   remis à zéro seulement après une connexion stable. Au retour au premier plan ou après un retour réseau, il sonde
   la session avant de la remplacer. Il expose **deux états séparés** par environnement :
   - `transport` : `connecting`, `connected`, `offline`, `incompatible` ou `unauthorized` ;
   - `data` : `fresh`, `syncing` ou `stale`.

   Un snapshot en cache reste lisible hors ligne, mais marqué périmé. `onConnectionChange` reçoit un
   `environmentId`. C'est le modèle de T3 Code
   ([benchmark §1.1](./0001-remote-environments-benchmark.md)).

3. **Un snapshot versionné** : on ajoute `revision` (entier monotone persistant, incrémenté à chaque mutation qui
   provoque un `snapshot-changed`). À la reconnexion, le client envoie `snapshot { since: revision }` et reçoit
   `unchanged` ou le snapshot complet. On ne fait pas de delta en v1. La part la plus coûteuse du snapshot
   (`projects[].image`) est sortie dans une commande `project-image` mise en cache par le client.
4. **Des abonnements** pour couper le broadcast global : `subscribe { threads: [...], terminals: [...] }`, idempotent
   et remplacé à chaque appel. Le daemon ne pousse `conversation-event` et `terminal-event` qu'aux sockets abonnées.
   `snapshot-changed` reste diffusé à tous. Les clients qui n'envoient pas `subscribe` (le desktop actuel, jusqu'à
   ce qu'il migre) gardent le broadcast complet, ce qui assure la compatibilité. Le runtime client renvoie
   l'abonnement courant après chaque reconnexion, sans que l'UI ait à le redemander. Le desktop garde abonnés les
   threads dont un Run est actif, pour qu'ouvrir un thread en cours ne demande pas de replay.
5. **Un flux d'activité persistant** pour le « reviens plus tard » et les notifications. C'est une table
   `activity_feed (sequence PK, thread_id, kind, created_at)`, avec `kind ∈ run-completed | run-failed |
run-interrupted | awaiting-approval | asked-question | pr-merged | settled`, et une commande
   `activity-feed { after }`. Chaque entrée porte un **deep link** `chef://env/<environmentId>/thread/<threadId>`.
   C'est ce flux qui permet au desktop de marquer « 3 threads terminés sur le VPS » après une nuit hors ligne, sans
   rejouer chaque thread, et c'est lui qui alimente le notifier (§8). `ThreadActivity` (en mémoire) reste la vue
   « live ».
6. **Une rétention du scrollback terminal** : `terminal_events` n'a aucune borne, et rejouer une longue session à
   distance coûte cher. On propose un plafond par session (par exemple les 2 dernières MiB). On ajoute `floor` à
   `TerminalReplay` : si `after < floor`, le daemon renvoie `cursor = floor` et le client affiche « historique
   tronqué ». Plus tard, on pourra sérialiser l'écran courant (xterm headless côté daemon) pour reprendre sans
   rejouer **(à évaluer)**.
7. **Des approbations accessibles à distance** : c'est déjà le cas, puisque `respond-approval` vient de n'importe
   quel client et que l'approbation n'a pas de timeout. On ajoute seulement l'event au flux d'activité (point 5)
   pour pouvoir notifier.

Règle à conserver : **un event live n'est jamais une source**. Le client applique les events par `sequence`
contiguë et recharge via `conversation` ou `attach-terminal` dès qu'il voit un trou, comme le font déjà
`use-conversation.ts` et `terminal-stream.ts`.

---

## 6. Credentials agent et auth git/forge sur un environnement distant

**Principe : les secrets restent sur l'environnement qui les utilise.** Le client ne voit que des statuts
(`AgentAccountStatus`, `ForgeStatus`), comme aujourd'hui. La règle « No SDK or secret in the renderer » s'étend
naturellement au cas distant.

- **Claude, sign-in abonnement** : le flux `start-agent-account-login` → URL poussée → `submit-agent-account-login-code`
  marche déjà sur un daemon distant. L'URL s'ouvre dans le navigateur **du client** (`setWindowOpenHandler` →
  `shell.openExternal`) et le code est collé dans l'UI. C'est ce qui rend l'onboarding d'un VPS faisable sans SSH
  interactif. À vérifier sur un Linux headless : il faut confirmer que `claude auth login --claudeai` imprime bien
  l'URL et attend le code sur stdin sans navigateur local **(à vérifier)**.
- **Claude, compte par défaut** : il hérite de l'environnement du process daemon. Sous systemd, on passe
  `ANTHROPIC_API_KEY` ou les variables du provider via `EnvironmentFile=` (en `0600`), jamais par le protocole. On
  documente que `resolve()` n'impose le mode abonnement **qu'aux comptes additionnels**.
- **Multi-comptes** : `agent-accounts/<id>` est propre à chaque environnement. Un même compte Claude peut être
  connecté sur plusieurs environnements, mais chaque login est indépendant. Les éventuelles limites de sessions
  concurrentes côté Anthropic restent à vérifier **(à vérifier)**.
- **Login shell non interactif** : un daemon lancé par SSH ou par un service ne voit que le `PATH` d'un login shell
  non interactif (`sh -lc`). `chef-daemon doctor` vérifie que `claude`, `gh`, `git` et le bon Node y sont trouvés,
  et que le réseau sortant fonctionne. C'est le piège n° 1 signalé par T3 Code et Codex
  ([benchmark §5](./0001-remote-environments-benchmark.md)).
- **Forges** (`gh`/`glab`/`tea`/`fj`) : l'auth CLI se fait sur l'environnement. En v1, on documente qu'il faut lancer
  `gh auth login` en SSH. Ensuite, un **terminal d'environnement** (étape 16), c'est-à-dire un `open-terminal` sans
  thread, avec cwd = `$HOME`, dans un nouveau type de session, rend actionnables depuis Chef les messages « Sign in
  with gh auth login ». L'autre piste, `gh auth login --with-token` via le protocole, ferait transiter un secret par
  le client : elle est rejetée.
- **Push git** : le prompt est déjà désactivé (`GIT_TERMINAL_PROMPT=0`). Sur un VPS, on recommande
  `gh auth setup-git` (helper HTTPS) ou une clé SSH dédiée. On **déconseille l'agent forwarding** (`ssh -A`) : le
  Run survit au tunnel et perdrait l'accès en cours de route.
- **Fraîcheur des bases** : `withWorktree()` part de la branche locale. Avant `worktree add`, le daemon fait **par
  défaut** un `git fetch` de la branche de base, désactivable par Repository (Q6 tranchée, étape 7). Ça évite de
  démarrer sur un `main` vieux de plusieurs semaines. Conductor et Capy font de même.
- **Fichiers ignorés** : un worktree neuf n'a que les fichiers suivis. Un Project peut déclarer des fichiers ignorés
  à copier depuis son checkout principal (`.worktreeinclude`, par exemple `.env.local`) et un script de setup
  lancé dans le worktree (étape 7). Sur un environnement distant, ces fichiers doivent exister dans le checkout
  **de cet environnement** : ils ne transitent jamais par le client.
- **Politique d'approbation à distance** : aucun défaut n'est forcé selon le transport. C'est le **scope** du token
  qui décide (§4, recommandation 3) : un token mobile sans `terminal` ni `admin` ne peut pas ouvrir de shell. Le mode `auto` reste
  un choix explicite par Thread (Q7 tranchée).

---

## 7. Packaging du daemon

État actuel : `apps/daemon` est bundlé par `bun build … --target=node` en `dist/index.js`, avec `better-sqlite3`,
`node-pty` et `@anthropic-ai/claude-agent-sdk` en externals. `tooling/native-modules.mjs` reconstruit les natifs pour
le Node courant. Le desktop embarque `dist` et `node_modules` dans `resources/`. Il n'y a ni CLI, ni service.

Proposition :

1. **CLI `chef-daemon`** (bin dans `apps/daemon/package.json`), avec ces sous-commandes :
   - `serve` (par défaut, au premier plan, logs evlog sur stdout) ;
   - `serve --data-dir --projects-dir --listen --tailscale-serve` (les options priment sur `CHEF_DATA_DIR` et
     `CHEF_PROJECTS_DIR`) ;
   - `status [--json]` (se connecte à la socket et affiche `hello`) ;
   - `doctor` (CLI agents et forges dans le login shell, version de Node, réseau sortant, chemins résolus) ;
   - `pair` (lien et QR code) et `devices` (V2) ;
   - `install-service` et `uninstall-service`.
     Le comportement sans argument reste celui d'aujourd'hui, pour que le spawn par le desktop ne casse pas.
2. **Artefact autonome et installation par SSH** : un tarball par cible (`linux-x64`, `linux-arm64`,
   `darwin-arm64`) avec `dist/`, les `node_modules` natifs déjà construits et un wrapper `bin/chef-daemon`. Le
   prérequis est **un Node système de la même ABI** que celle de la construction. Option à évaluer : embarquer un
   Node portable pour supprimer ce prérequis **(à évaluer)**. On produit l'artefact avec un nouveau script
   `bun run package:daemon`, qui réutilise la logique de copie des natifs de `apps/desktop/tooling/package.mjs`, à
   factoriser. Pour un environnement SSH géré, le desktop vérifie `~/.chef/runtime/<version>` sur l'hôte et y
   **pousse le tarball par SSH** s'il manque. L'hôte n'a pas besoin d'accéder aux releases, et le dépôt reste privé.
   Il lance ensuite le daemon en mode « start or attach » : il le démarre s'il ne tourne pas, sinon il s'y rattache.
   Le desktop note `launchedBy: <clientId>` et n'arrête **jamais** un daemon qu'il n'a pas lancé, ni un daemon géré
   par un service.
3. **systemd (Linux et VPS)** : une **unité utilisateur** `~/.config/systemd/user/chef-daemon.service`
   (`ExecStart=…/chef-daemon serve`, `Restart=on-failure`, `KillMode=control-group` pour que les PTY et SDK suivent,
   `EnvironmentFile=%h/.config/chef/daemon.env`) avec `loginctl enable-linger`, pour que le daemon survive à la
   déconnexion SSH. On ne fournit pas d'unité système root : le daemon doit tourner sous l'utilisateur qui possède
   les credentials.
4. **launchd (macOS)** : `~/Library/LaunchAgents/dev.chef.daemon.plist` (`KeepAlive`, `RunAtLoad`, logs dans
   `~/Library/Logs/Chef/`). Le **dataDir doit rester celui de l'app** (`~/Library/Application Support/Chef`),
   pour que le desktop retrouve le même daemon au lieu d'en lancer un second dans `~/.chef` (§2.1).
5. **Pas de veille pendant un Run** : tant qu'au moins un Run est actif, le daemon prend un inhibiteur de veille.
   C'est `caffeinate -i -w <pid>` sur macOS, `systemd-inhibit --what=sleep:idle` sur Linux, ou `powerSaveBlocker`
   quand c'est le desktop qui héberge le daemon. Il le relâche au dernier Run terminé. Le réglage est par
   environnement (« garder la machine éveillée pendant les Runs », activé par défaut). Sans lui, le Mac de la maison
   s'endort au milieu d'un Run (Capy et Codex ont le même réglage).
6. **Cohabitation avec le desktop** : si `hello` indique `managed: true` (lancé par un superviseur), le desktop ne
   spawn rien et ne tue jamais ce daemon (`stopStaleDaemon` est déjà réservé au dev).
7. **Mise à jour** : en v1, `hello` + capacités + un avertissement quand le daemon est plus vieux que le client. Un
   environnement SSH géré se met à jour en poussant la nouvelle version dans `~/.chef/runtime/` au prochain
   rattachement, si aucun Run n'est actif. Un `chef-daemon self-update` avec essai et rollback reste optionnel
   (étape 19).
8. **Docker** : possible, mais secondaire. Il faut que les CLI (`git`, `gh`, `claude`) soient dans l'image, que
   `HOME`, `dataDir` et `projectsDir` soient sur des volumes et qu'un PTY soit disponible. L'isolation est
   intéressante, mais l'image devient lourde et l'expérience terminal moins bonne (le shell est celui de l'image).
   C'est à garder pour un « environnement jetable » plus tard, pas comme cible v1.

---

## 8. Client mobile futur

Deux options :

- **Même protocole, connexion directe** au daemon via Tailscale + `wss` + token d'appareil (§4, V2). Tout est déjà
  typé (`@chef/protocol` et `@chef/domain` sont purs, sans I/O, donc réutilisables dans React Native), et
  `packages/client-runtime` (§5.2) porte la reconnexion. Les abonnements (§5.4), le snapshot sans images (§5.3) et
  `activity-feed` (§5.5) suffisent pour un client à faible bande passante. Limites : le téléphone doit faire partie
  du tailnet, et un OS mobile coupe les sockets en arrière-plan.
- **Relais** (service cloud qui maintient les connexions aux daemons et parle au mobile). Il permet les **push
  notifications** (APNs/FCM exigent un serveur) et la joignabilité hors tailnet. En contrepartie, il faut héberger
  un service, et le relais voit le trafic, sauf chiffrement de bout en bout.

Constat du benchmark : **tous les produits qui font du push mobile passent par un serveur**. T3 Code le dit
explicitement (« a direct or Tailscale connection alone does not enable push notifications »), et c'est aussi le
cas de Claude Code, Cursor et Happy ([benchmark §0](./0001-remote-environments-benchmark.md)).

**Recommandation : même protocole en direct pour le mobile v1**, avec rafraîchissement à l'ouverture de l'app via
`activity-feed { after }`. Les push notifications viennent d'un **notifier minimal**, livré avec l'étape 10 : le
daemon publie lui-même sur un topic **ntfy** (auto-hébergé ou ntfy.sh, URL et topic dans les réglages de
l'environnement) chaque entrée du flux d'activité qui mérite une alerte. Ce sont `awaiting-approval`,
`asked-question`, `run-completed` et `run-failed`, avec le titre du Thread, le nom de l'environnement et le deep
link. Le notifier se tait quand un client signale sa **présence** sur ce Thread (desktop au premier plan sur ce
Thread). Ce n'est pas un relais complet, puisque seul un résumé court sort, jamais le transcript.

Si un relais devient un jour nécessaire (mobile hors tailnet, push natifs APNs/FCM), ce sera un **broker chiffré de
bout en bout** sur le modèle de Happy, ou un tunnel non proxifiant comme T3 Connect, jamais un proxy qui voit le
trafic en clair (NG5). Côté protocole, cela impose dès maintenant :

- que tout ce qui est « vue » soit servi par commande (pas de calcul côté renderer qui suppose le desktop) ;
- que le mobile ne reçoive jamais de chemin à ouvrir localement (`chooseDirectory` reste réservé au desktop) ;
- que les commandes soient scopées (§4, recommandation 3) : un token « mobile » par défaut porte `read` et `operate`, sans
  `terminal` ni `admin` (Q8 tranchée).

---

## 9. Plan de migration incrémental

Chaque étape correspond à une PR mergeable seule, qui laisse l'app locale fonctionnelle. Les étapes sont numérotées
dans l'ordre recommandé :

- **les étapes 1 à 6** suffisent pour piloter un VPS par SSH (un environnement actif à la fois) ;
- **les étapes 1 à 10** forment le premier jalon complet : « j'ajoute `vps` depuis Settings > Environments, Chef
  installe et lance le daemon, je dispatche un Thread, je reçois une notification ntfy quand il a fini, et je relis
  depuis n'importe quelle machine ».

Le détail des sources de chaque changement est dans le
[benchmark, §4.2](./0001-remote-environments-benchmark.md).

1. **Handshake `hello`, version de protocole et capacités.** Ajoute `HelloCommand`/`HelloResponse`,
   `protocolVersion`, `environmentId` et `capabilities`. Le daemon accepte `hello` (les anciens clients sans `hello`
   restent acceptés). Main l'envoie après `open` et expose la version et les capacités au renderer. Règle : une
   fonction se détecte par capacité, jamais par version (§5.1).
   Fichiers : `packages/protocol/src/index.ts`, `apps/daemon/src/index.ts`, `apps/desktop/src/main/index.ts`, test
   dans `apps/desktop/tests/bootstrap.e2e.ts`.
2. **Permissions par commande.** Chaque membre de `Command` déclare son scope (`read`, `operate`, `terminal`, `git`
   ou `admin`), via une table exhaustive vérifiée au typecheck. Le dispatcher du daemon vérifie le scope de la
   connexion avant chaque handler. La socket Unix reçoit `admin`, donc rien ne change en local. `hello` renvoie
   les scopes de la connexion (§4, recommandation 3).
   Fichiers : `packages/protocol/src/index.ts`, `apps/daemon/src/index.ts`, tests daemon.
3. **Identité d'environnement.** `Machine` gagne `name` (par défaut `os.hostname()`) et `platform`, avec une
   migration `ALTER TABLE machine ADD COLUMN name` et une commande `rename-machine`. La page General affiche le nom
   et permet de l'éditer. Côté client, chaque environnement peut aussi avoir un `nickname` local à l'appareil.
   Fichiers : `packages/domain/src/index.ts`, `packages/database/src/index.ts`, `packages/protocol/src/index.ts`,
   `apps/daemon/src/index.ts`, `apps/desktop/src/renderer/pages/settings/ui/GeneralSettings.tsx`.
4. **CLI daemon et configuration explicite.** Ajoute `serve`, `status [--json]` et `doctor` (§6, §7.1), ainsi que
   les options `--data-dir`/`--projects-dir` (les variables d'environnement restent supportées), avec l'affichage
   des chemins résolus au démarrage. `pair` arrive avec l'étape 14. Le comportement par défaut ne change pas.
   Fichiers : `apps/daemon/src/index.ts` (extraction de `start` en `src/cli.ts`), `apps/daemon/package.json` (`bin`).
5. **`packages/client-runtime` et `EnvironmentPool` dans main, avec un seul environnement local.** Refactor sans
   changement visible. La logique de connexion est extraite dans un package pur (supervisor par environnement,
   backoff à jitter, états `transport`/`data`, §5.2). Les IPC `chef:*` portent un `environmentId`, et
   `onConnectionChange` est déclaré par environnement.
   Fichiers : `packages/client-runtime` (nouveau), `apps/desktop/src/main/index.ts` (→ `main/environments.ts`),
   `apps/desktop/src/preload/index.ts`, `apps/desktop/src/renderer/shared/api/index.ts`.
6. **Environnement SSH géré : packaging, services et tunnel.** Ajoute les éléments suivants :
   - `bun run package:daemon` (tarball par cible), les templates systemd et launchd, `chef-daemon
install-service`, et `managed: true` dans `hello` ;
   - l'inhibiteur de veille pendant les Runs (§7.5) ;
   - le registre `userData/environments.json` (`{ id, nickname, routes: [{ kind: "local" | "ssh", … }] }`) ;
   - l'installation du runtime par SSH, le démarrage ou rattachement (`launchedBy`) et le gestionnaire de tunnel
     `ssh -N -L` (démarrage, surveillance, nettoyage de la socket locale) ;
   - une page Settings > Environments (ajout depuis un alias de `~/.ssh/config`, test via `hello` et `doctor`,
     suppression).

   Le renderer n'affiche encore que l'environnement actif, qu'on peut changer. Les anciennes étapes « registre et
   tunnel » et « packaging » sont fusionnées, car l'installation par SSH a besoin des deux.
   Fichiers : `apps/daemon/tooling/package.mjs` (nouveau), `apps/daemon/packaging/*`, `package.json` racine,
   `apps/desktop/src/main/environments.ts`, `main/ssh-tunnel.ts`, `main/ssh-install.ts`, preload,
   `renderer/pages/settings/ui/EnvironmentsSettings.tsx` (+ route).

7. **Base fraîche et préparation des worktrees.** Fetch de la branche de base avant `worktree add`, activé par
   défaut et désactivable par Repository. Ajoute la copie des fichiers ignorés déclarés (`.worktreeinclude`) et un
   script de setup par Project lancé dans le worktree (§6).
   Fichiers : `apps/daemon/src/threads.ts`, `apps/daemon/src/conversations.ts`, `packages/database`, réglages
   Project.
8. **Renderer multi-environnements (lecture).** Ajoute un store de snapshots par environnement (en cache, lisible
   hors ligne et marqué périmé), une sidebar groupée par environnement avec un badge par Thread et des routes de
   Thread préfixées par l'environnement (`/env/$environmentId/thread/$threadId`). Les vues Activity et Spending
   agrègent côté client.
   Fichiers : `renderer/shared/api`, `renderer/app/Layout.tsx`, `renderer/entities/*`, routes `renderer/app`.
9. **Dispatch.** Ajoute dans le composer de nouveau Thread :
   - un sélecteur d'environnement avec une option **Auto** (§3.3) ;
   - le choix du mode de workspace ;
   - la recherche d'un Project correspondant par `remoteKey` ;
   - un flux « cloner ce repo sur <env> » quand il manque ;
   - l'action « Importer les clones existants », qui relie les dépôts déjà présents sur l'environnement par
     `remoteKey`.

   Les comptes et modèles viennent du snapshot cible. Une commande `environment-load` (CPU, RAM, Runs actifs)
   alimente le mode Auto.
   Fichiers : `renderer/pages/*` (composer), `renderer/features/manage-project/*`, `packages/protocol`,
   `apps/daemon/src/index.ts`.

10. **Flux d'activité persistant et notifier.** Ajoute la table `activity_feed` (kinds de §5.5, avec deep link), la
    commande `activity-feed { after }`, un badge « terminé ou en attente pendant votre absence » par environnement,
    le notifier ntfy par environnement et le signal de présence client (§8). Les liens `chef://env/…/thread/…` sont
    gérés par le desktop.
    Fichiers : `packages/database`, `apps/daemon/src/conversations.ts` (émission), `apps/daemon/src/notifier.ts`
    (nouveau), `packages/protocol`, renderer, `apps/desktop/src/main` (protocole `chef://`).
11. **Chemins côté daemon.** Ajoute une commande `list-directory { path }` (bornée à `$HOME` et `projectsDir`) et
    fait utiliser par `RepositoryPicker` et `RelocateRepositoryDialog` un navigateur servi par le daemon quand
    l'environnement n'est pas `local`. Sur un environnement distant, « cloner » reste le chemin proposé par défaut.
    Fichiers : `packages/protocol`, `apps/daemon/src/index.ts` (+ `projects.ts`), les deux composants cités.
12. **Abonnements et snapshot allégé.** Ajoute `subscribe` (renvoyé automatiquement par le runtime client à la
    reconnexion), `snapshot { since }` avec `revision`, et la commande `project-image`. Le broadcast reste complet
    pour les clients non abonnés.
    Fichiers : `packages/protocol`, `packages/database` (révision), `apps/daemon/src/index.ts` (`broadcast`),
    `packages/client-runtime`, `renderer/pages/thread/model/*`.
13. **État propre à l'appareil : sélection et Drafts.** `select-project` et `select-thread` deviennent client-side.
    La table `navigation` est conservée en lecture pour la migration, puis abandonnée. Les Drafts passent côté
    client (Q4 tranchée) : on les rédige hors ligne, on les dispatche sur n'importe quel environnement, et ils
    servent de file d'attente pour un environnement hors ligne. `markDraftLaunched` devient une opération client.
    Les drafts existants sont importés une fois depuis chaque daemon.
    Fichiers : `apps/daemon/src/index.ts`, `packages/database`, `renderer/shared/api`, `Layout.tsx`, store client
    des Drafts.
14. **Listener TCP et pairing (V2).** Ajoute `--listen` et `--tailscale-serve`, la table `devices` (hash du token,
    nom, scopes, `last_seen_at`), les commandes `chef-daemon pair` (lien `chef://pair?env=…#<secret>` et QR code),
    `pair-device`, `list-devices` et `revoke-device`, les tickets WebSocket courts, la vérification d'`Origin` et les
    routes `direct` côté desktop (token dans `safeStorage`).
    Fichiers : `apps/daemon/src/index.ts` (upgrade HTTP), `apps/daemon/src/devices.ts` (nouveau),
    `packages/database`, `packages/protocol`, `apps/desktop/src/main/environments.ts`.
15. **Rétention du scrollback terminal.** Ajoute un plafond par session, `floor` dans `TerminalReplay` et l'UI
    « historique tronqué ».
    Fichiers : `packages/database` (`appendTerminalEvent`, `terminalReplay`), `packages/protocol`,
    `renderer/pages/thread/model/terminal-stream.ts`.
16. **Terminal d'environnement.** Ajoute un nouveau type de session sans thread (cwd `$HOME`) pour lancer
    `gh auth login`, `claude update`, etc., depuis Settings.
    Fichiers : `packages/domain` (`Session`), `packages/database` (`sessions.thread_id` nullable ou nouvelle table),
    `apps/daemon/src/terminals.ts`, renderer Settings.
17. **Handoff « Continuer sur… ».** Met en œuvre §3.5 : commandes `export-thread-handoff` (bundle Git + contexte
    budgété) sur la source et `import-thread-handoff` sur la cible, transfert par le client, marquage du Thread
    source, et action « Continuer sur… » dans le menu du Thread.
    Fichiers : `packages/protocol`, `apps/daemon/src/handoff.ts` (nouveau), `apps/daemon/src/threads.ts`,
    `apps/daemon/src/conversations.ts`, renderer (menu du Thread).
18. **Archivage automatique et mise en sommeil, côté daemon.** Ajoute :
    - des règles évaluées par le daemon, même sans client connecté : archiver un Thread dont la PR est fusionnée ou
      qui est inactif depuis N jours, sauf s'il a du travail en cours ou une approbation en attente ;
    - une action optionnelle de nettoyage du worktree à l'archivage ;
    - une mise en sommeil (snooze) jusqu'à une date, qui réveille le Thread quand même sur une approbation, une
      question ou un échec.

    Les règles sont réglables par environnement.
    Fichiers : `apps/daemon/src/threads.ts`, `apps/daemon/src/pull-requests.ts`, `packages/database`,
    `packages/protocol`, renderer (sidebar, réglages).

19. **Mise à jour automatique (optionnelle).** `chef-daemon self-update <version>` installe une version exacte et
    la lance en essai jusqu'à la fin des migrations, avec un snapshot SQLite pris avant. En cas d'échec, il revient
    à l'ancienne version. Ne se fait que quand aucun Run n'est actif, ou après confirmation. À ne lancer que si le
    décalage de versions devient pénible malgré les capacités (étape 1) et la mise à jour par SSH (§7.7).
    Fichiers : `apps/daemon/src/cli.ts`, `apps/daemon/src/self-update.ts` (nouveau), `apps/daemon/packaging/*`.

Chaque PR suit `docs/agents/testing.md` (e2e Playwright pour le desktop, tests daemon dans `apps/daemon/tests`).
Pour les étapes 6, 14 et 17, un test e2e avec deux daemons isolés (`CHEF_DATA_DIR` distincts) est nécessaire.

---

## 10. Questions ouvertes

Les questions tranchées gardent leur numéro pour que les renvois restent valables.

1. **Spec #1 et terminologie** : **tranchée**. Le terme est **Environment**, dans l'UI comme dans le domaine : un
   daemon, sa machine, ses fichiers, ses credentials et son état. C'est le même mot, défini de la même façon, que
   chez T3 Code. L'entité `Machine` reste le stockage de l'identité. La relecture de la spec #1 reste à faire pour
   vérifier qu'il n'y a pas de conflit **(à vérifier)**.
2. **Un daemon par utilisateur ou par machine ?** On recommande un daemon par utilisateur OS (credentials de
   l'utilisateur, `umask 077`). Faut-il prévoir plusieurs daemons sur un même hôte (un `dataDir` par instance) ?
3. **Regroupement de Projects entre environnements** : **tranchée**. `remoteKey` suffit, sans identifiant de
   Project « logique ». La clé suit le remote `upstream` quand il existe, et l'UI affiche `origin` pour qu'un fork
   ne se confonde pas avec son amont. Le regroupement est purement visuel et ne route jamais de travail.
4. **Drafts** : **tranchée**. Ils passent côté client (étape 13), pour être rédigés hors ligne et sur mobile, puis
   dispatchés n'importe où. Ils servent aussi de file d'attente vers un environnement hors ligne.
5. **Handoff de Thread** : **tranchée**. Oui, via « Continuer sur… » (§3.5, étape 17), sans migration de session SDK
   (NG2).
6. **Fetch automatique** avant la création d'un worktree : **tranchée**. Oui, par défaut, désactivable par
   Repository (étape 7).
7. **Politique d'approbation à distance** : **tranchée**. Pas de défaut forcé selon le transport. Ce sont les
   scopes du token qui limitent ce qu'un appareil peut faire, et le mode `auto` reste un choix explicite par Thread
   (§6).
8. **Portée par appareil** : **tranchée**. Oui, via des scopes déclarés par commande dès l'étape 2. Un token mobile
   porte par défaut `read` et `operate`.
9. **Rétention** : quel plafond pour `terminal_events`, et faut-il aussi borner `conversation_events` (les
   `thinking-delta` sont volumineux) ?
10. **Version skew** : **tranchée** pour la v1. Les capacités dans `hello` et un avertissement quand le daemon est
    plus ancien que le client. Un environnement SSH géré est mis à jour au rattachement (§7.7), et
    `chef-daemon self-update` reste optionnel (étape 19).
11. **Credentials Claude sur macOS** : un daemon lancé par launchd a-t-il accès au Keychain de la session ?
    **(à vérifier)**
12. **Docker** : faut-il un « environnement jetable par Thread » à terme ? Dans ce cas, l'ownership serait par Thread
    et non plus par daemon.
