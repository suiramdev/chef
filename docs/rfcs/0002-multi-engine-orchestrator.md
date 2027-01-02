# RFC 0002 : orchestrateur multi-moteurs

> **Remplacée.** Pi a été retiré de Chef. Une couche d'adaptateurs, `apps/daemon/src/engines/adapter`, pilote à sa place les CLI de l'utilisateur (Claude Code, Codex, OpenCode et Antigravity) par ACP.

- Statut : brouillon. Ce document décrit un design, il ne contient pas de code.
- Périmètre : `apps/daemon/src` (orchestrateur, comptes agent, harness), `packages/domain`, `packages/protocol` et `packages/database`.
- RFC liée : [RFC 0001, environnements distants](https://github.com/Romariin/chef/pull/126). Cette RFC-ci suppose ce qui y est décidé : un daemon headless par environnement, plusieurs environnements par client et un protocole commun à desktop et mobile.
- PR liées : #71 (moteur Codex, WIP) et #70 (limites d'usage Claude, WIP).
- Décisions du propriétaire (21 oct. 2026) : migration vers **Effect 4**, Pi **en mode auto uniquement**, OpenCode en **natif `opencode serve`** (ACP en repli), **OMP et Pi** tous deux supportés. Voir §9.

> Méthode : la partie « État actuel » s'appuie sur la lecture de `main` au commit `62fb3e2`. Les références `fichier:ligne` pointent vers ce commit.
> Pour la partie moteurs et solutions open-source, j'ai lu le **code source** des projets, en clone au 20–21 oct. 2026. Les liens sont épinglés sur le commit lu.
> Un point non confirmé dans le code est marqué **(à vérifier)**.

> **Révision du 3 nov. 2026 (décision du propriétaire).** Chef n'a plus qu'**un moteur, livré avec l'app : Pi**, toujours derrière le contrat neutre `EngineDriver`.
>
> - **Pi** est **embarqué dans le daemon** via le SDK `@earendil-works/pi-coding-agent` (version épinglée), et non plus via `pi --mode rpc`. Chef possède ses répertoires (`<data>/pi`, `PI_CODING_AGENT_DIR`), ses réglages (en mémoire) et ses identifiants (scellés dans SQLite par `SecretStore`). Rien n'est chargé depuis `~/.pi` ou le workspace (extensions, réglages, skills, prompts, thèmes, `mcp.json`).
> - **Tous les autres moteurs sont retirés**, Claude Code compris (après un passage intermédiaire sur son binaire embarqué). Les migrations v9 et v12 rattachent leurs Threads et bots au compte Pi par défaut, qui est créé automatiquement (historique lisible, nouvelle session au prochain message), et suppriment leurs comptes et les dossiers de profil Claude créés par Chef.
> - **Fonctions retirées avec Claude Code** : mode plan, rewind, fast mode, `autoCompactWindow`, fenêtres de quota, profils multi-comptes, création et suppression de comptes.
> - **NG3 est levé** : Pi reçoit les approbations, les questions, la délégation et la génération structurée de Chef via une extension inline (`tool_call`) et des outils custom (`ask_user_question`, `delegate`, `submit_result`). La capacité `tools.mcpInjection` devient `tools.delegation`.
> - **Skills** : installés par Chef dans `<data>/skills` (`npx skills@1 --agent pi`), puis chargés par Pi via `additionalSkillPaths`.
> - **MCP** : l'extension MCP intégrée à Pi (avec codemode et `tool_search`) est alimentée par un registre Chef (migration v11, Settings › MCP). Les secrets et tokens OAuth sont scellés, et chaque appel MCP passe par la porte d'approbation.
> - **Politique d'abonnement** : un abonnement Claude ne passe jamais par Pi, et Chef n'embarque aucune extension qui se fait passer pour le client d'un autre éditeur (par exemple `pi-claude-auth`). Le fournisseur `anthropic` n'accepte qu'une clé API.
>
> Les sections ci-dessous décrivent le design multi-moteurs d'origine ; là où elles contredisent cette révision, la révision l'emporte.

---

## 1. Contexte

Chef ne fait tourner qu'un seul moteur, Claude Code, via `@anthropic-ai/claude-agent-sdk`. Le domaine connaît pourtant quatre « harness » : `claude`, `codex`, `opencode` et `amp`. Les trois derniers sont détectés sur la machine, mais l'UI affiche pour eux « no conversation adapter ». Le propriétaire veut pouvoir lancer un Thread avec **OpenCode**, **Pi**, **OMP** et **Codex** en plus de Claude Code. Il veut aussi nettoyer l'orchestrateur actuel, qui est une v-1 écrite autour du SDK Claude.

### Ce qu'est OMP

**OMP = [oh-my-pi](https://github.com/can1357/oh-my-pi)** (`can1357/oh-my-pi`, Stencil Labs, licence MIT, paquet `@oh-my-pi/pi-coding-agent` v18.12.4, environ 36k étoiles). C'est un **fork de Pi** de Mario Zechner, avec en plus des outils LSP et DAP, des kernels Python et Bun persistants, des sous-agents et des « hashline edits ». Il offre quatre points d'entrée : la TUI, `omp -p`, un SDK Node, et `omp --mode rpc` / `omp acp` sur stdio.

Pour Chef, la conséquence est qu'OMP et Pi partagent une base (format de session, RPC proche), mais **leurs RPC divergent** (`rpc-compat.ts` côté OMP). OMP parle **ACP nativement**, Pi non. Je n'ai trouvé aucune autre interprétation crédible de « OMP » pour un agent de code.

**Décision** : on supporte **les deux**. OMP passe par le preset ACP natif (`omp acp`) et Pi par son RPC natif (`pi --mode rpc`). On n'essaie **pas** de mutualiser un client RPC Pi/OMP : leurs RPC divergent, et chaque adapter suit son propre moteur.

---

## 2. État actuel

### 2.1 Comment un Run se déroule aujourd'hui

1. `start-conversation` / `send-message` (`apps/daemon/src/index.ts:822-835`) appellent `ConversationManager.start/send` (`conversations.ts:207-305`).
2. `reserve()` valide mentions, pièces jointes et skills, puis crée un `LiveRun` (`conversations.ts:820-921`).
3. La transaction DB `beginConversationRun` écrit le run et les events du message utilisateur (`packages/database/src/index.ts:1499-1604`).
4. `execute()` est lancé en `void`. Il prépare les workspaces (checkout ou worktree), le titre et la branche, assemble le prompt (project-context JSON, pièces jointes, mentions), puis appelle `runAgent` (`conversations.ts:1140-1347`).
5. `runAgent` est **un simple `if`** : `if (request.harnessId === "claude") return runClaude(request)` (`agents.ts:83-87`).
6. `runClaude` (`claude.ts:70-565`) crée la `query()` du SDK. Il traduit `stream_event`, `assistant`, `user/tool_result` et `result` en callbacks `onText`, `onThinking`, `onToolActivity`, `onUsage` et `onSession`. Les permissions passent par `canUseTool` → `onApproval`.
7. `ConversationManager` transforme ces callbacks en `ConversationEvent`. `emit()` sérialise par run : `appendConversationEvent`, puis `publish` (broadcast WebSocket) (`conversations.ts:976-1009`).
8. Interruption : `cancel-run` déclenche l'abort du `controller` et refuse les approbations en attente, puis `runClaude.stop()` tue l'arbre de process (`processes.ts:102-224`).
9. Reprise : `onSession(id)` écrit `threads.harness_session_id` et `harness_session_cwd`. Au tour suivant, cette valeur part en `resume`, et le cwd est forcé à celui de la session (`conversations.ts:1240-1247`, `1302`).

**Ce qui est déjà générique et qu'on garde.** Le modèle d'event persisté (`ConversationEvent`, `packages/domain/src/index.ts:807-874`) et le replay par `sequence`/`watermark`. La politique d'approbation, qui ne voit que `AgentApprovalAction {command | file-edit}` (`approval-rules.ts`). La couche workspace (`threads.ts`). La terminaison d'arbre de process (`processes.ts`). La détection de binaires (`harnesses.ts:31-113`). Il existe aussi **une ébauche d'interface**, `AgentRequest` avec ses callbacks (`agents.ts:54-81`). Le problème est qu'elle reprend une à une les options du SDK Claude.

### 2.2 Fuites de Claude dans les couches « neutres »

| Où                                                      | Fuite                                                                                                                                                                                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `domain:76` et `domain:80`                              | Deux enums incohérents : `HarnessId` (4 valeurs) et `AgentHarnessId` (`claude`, `codex`). `Thread.harnessId` utilise le premier (`domain:329`), les comptes le second (`domain:90`). |
| `domain:104`, `domain:332-335`                          | `EffortLevel = low…max`, `fastMode`, `planMode` : c'est l'échelle et les modes de Claude Code.                                                                                       |
| `domain:102`, `domain:128`                              | `autoCompactWindow` (100k–1M), qui est le réglage Claude Code.                                                                                                                       |
| `domain:562-566`, `protocol:292`                        | `ApprovalQuestion` et `answers` reprennent l'input de l'outil `AskUserQuestion`.                                                                                                     |
| `domain:852-860`                                        | `approval-requested.toolName` et `input` (le JSON brut de l'outil Claude, en string), plus `plan` (`ExitPlanMode`).                                                                  |
| `domain:630-640`                                        | `ToolOperation {command, path, pattern}`, dérivé des inputs `Bash/Read/Edit/Grep`. `toolName` contient le nom Claude brut.                                                           |
| `domain:594-595`, `domain:585`                          | `cacheReadTokens`/`cacheWriteTokens` et `costUsd`, qui vient de `total_cost_usd` côté Claude.                                                                                        |
| `database:362`                                          | `agent_accounts.harness_id CHECK IN ('claude','codex')`. Ajouter un moteur demande une migration de table.                                                                           |
| `database:358`, `database:1740-1759`                    | `harness_session_cwd`, qui existe parce que Claude range ses sessions par cwd.                                                                                                       |
| `database:1113-1118`, `agent-accounts.ts:187`           | Seuls les comptes Claude avec config dir sont acceptés.                                                                                                                              |
| `prompt-context.ts:288-292`, `conversations.ts:755`     | Skills lus dans `~/.claude/skills`, prompt « invoke the Skill tool ».                                                                                                                |
| `conversations.ts:97-106`, `conversations.ts:1066-1067` | Noms d'outils Claude en dur, message « Claude Code needs your decision… ».                                                                                                           |

### 2.3 Code smells (sélection, avec références)

1. **`ConversationManager` est une god class** (`conversations.ts:195-1538`, fichier de 1 558 lignes). Elle gère à la fois les pièces jointes, les images, le rendu de transcript, les mentions, les skills, les worktrees, la politique d'approbation, la délégation, la sérialisation des events et les titres.
2. **`runClaude` est une closure d'environ 500 lignes** (`claude.ts:70-565`). Neuf variables mutables partagées (`streamed`, `messageId`, `tools`, `toolBlocks`, `activeQuery`, `cleanup`…, `claude.ts:80-123`) mélangent le cycle de vie du process, le parsing du stream et la machine d'états des outils.
3. **Pas de dispatch moteur.** `agents.ts:83-87` se résume à un `if`. Le gating « est-ce Claude ? » est dispersé dans `harnesses.ts:117-123`, `agent-accounts.ts:187`, `314`, `409`, `473`, `511` et `database:1113`. `readClaudeUsage` et `readClaudeModels` sont importés en direct dans `agent-accounts.ts:19`.
4. **Le handler de requêtes est une god function** (`index.ts:375-1266`) : environ 900 lignes de `if (command.type === …)`. L'allowlist d'erreurs y est copiée trois fois (`index.ts:1226-1236`, `1243-1250`, `1253-1258`).
5. **Quatre copies de l'appel « one-shot structuré »** à `runAgent`, avec une douzaine de champs identiques : `conversations.ts:1094-1117`, `rephrase.ts:184-208`, `draft-assistant.ts:94-117` et `commit-message.ts:196-219`. Le mapping d'erreurs est copié lui aussi.
6. **Usage mal attribué.** Le coût du draft-assistant et des messages de commit est enregistré via `recordRephraseUsage` (`draft-assistant.ts:111`, `commit-message.ts:212`). Spending le compte donc comme « rephrase ».
7. **Event sentinelle implicite.** `onUsage(null, resume)` avant la query (`claude.ts:389`) veut dire « génération démarrée », et `spending.ts:56-59` s'en sert pour compter. Ce protocole implicite n'est modélisé nulle part.
8. **Payloads d'approbation typés en string** : `toolName: string` et `input: string` en JSON (`agents.ts:18-19`), persistés tels quels (`domain:854-856`). L'UI doit re-parser un JSON propre à chaque moteur.
9. **Decode qui lève une exception dans `canUseTool`** : `Schema.decodeUnknownSync(Schema.Array(ApprovalQuestion))` (`claude.ts:288`). Si le SDK change la forme d'`AskUserQuestion`, tout le tour échoue.
10. **Duplications** : le spawn, l'identité et le kill dans `claude.ts:318-348` et `785-803`. Le strip des variables `GIT_*` est écrit quatre fois (`claude.ts:319-324`, `agent-accounts.ts:324-326`, `threads.ts:17-21`, `prompt-context.ts:48-52`). Le streaming et le découpage en chunks (constante magique `16384` répétée six fois) existent en double pour run principal et run enfant (`conversations.ts:1327-1340` et `1479-1493`).
11. **Write amplification.** Chaque delta de texte coûte une transaction SQLite (SELECT run, `MAX(sequence)`, INSERT, UPDATE) et un broadcast à tous les clients (`conversations.ts:987-1009`, `database:741-776`).
12. **Parsing quadratique** de l'input des outils : chaque `input_json_delta` re-parse tout le buffer, jusqu'à 64 KiB (`claude.ts:438-447`).
13. **Résolution de compte coûteuse à chaque tour** : `resolve()` relance la détection du binaire (`--version`) et, pour un profil additionnel, `claude auth status` (`agent-accounts.ts:374-404`).
14. **Erreurs faiblement typées.** Des `Error` nus remontent en « Couldn't process the request » (`index.ts:1251`). `probeClaude` transforme toute erreur, auth comprise, en fallback silencieux (`claude.ts:809`). On trouve aussi des `!` non vérifiés (`conversations.ts:1197`, `1209`, `1458`, `agent-accounts.ts:572`).
15. **Le mode auto contourne les règles `ask`.** `permission()` autorise tout ce qui n'est ni question ni plan (`conversations.ts:1022-1023`), y compris les `Read(/<checkout original>/**)` (`claude.ts:227-233`). En mode worktree, « ne pas toucher au checkout original » ne repose donc que sur le prompt.

### 2.4 Ce que montre la PR #71 (Codex, WIP)

`apps/daemon/src/codex.ts` (+1 048 lignes) pilote `codex app-server --listen stdio:// --strict-config` en JSON-RPC écrit à la main :

- `thread/start` et `thread/resume`, `turn/interrupt`, notifications `item/*` et `turn/*`.
- Approbations via `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, `item/permissions/requestApproval` et `item/tool/requestUserInput`.

La PR se branche sur **le même `AgentRequest` à callbacks**. Elle ajoute des `if harness === "codex"` dans `conversations.ts`, `agent-accounts.ts`, `threads.ts` et `index.ts`. C'est utile comme preuve de faisabilité. Elle montre aussi que sans interface, chaque moteur ajoute une couche de conditions. Le transport et les tests (`tests/fixtures/controlled-codex.mjs`) sont réutilisables tels quels dans un adapter.

La PR #70 (limites Claude) ajoute un « journal de limites » et une reprise après reset. Dans ce design, ça devient un event normalisé `limits.updated` et une capacité `quotaWindows` (§5.3).

---

## 3. Goals / Non-goals

### Goals

- **G1** : une interface `Engine` unique, en Effect, derrière laquelle Claude Code, Codex, OpenCode, Pi et OMP sont des adapters. Ajouter un moteur ACP générique ne doit coûter qu'une entrée de configuration.
- **G2** : un **schéma d'events normalisé** interne au daemon, traduit en `ConversationEvent` persistés. Le protocole client reste **agnostique du moteur**, ce qui est requis par la RFC 0001 (desktop, mobile, environnements distants).
- **G3** : des **capacités déclarées** par moteur et par modèle (reprise, interruption, steering, approbations, effort, plan, usage…). L'UI les affiche au lieu de supposer Claude.
- **G4** : une **supervision des process** commune (spawn, groupe de process, stderr borné, kill d'arbre, crash → erreur typée, reaper d'inactivité) et une détection commune de l'installation et de l'auth.
- **G5** : découper `ConversationManager` et `runClaude` en services testables, et supprimer les duplications listées en §2.3.
- **G6** : migration **par petites PR** sans régression. La première PR ne change aucun comportement.
- **G7** : passer le monorepo à **Effect 4** (daemon, desktop, `domain`, `protocol`, `database`). C'est la version utilisée par T3 Code (4.0.5) et par le client Effect officiel d'OpenCode (4.0.1), et l'adapter OpenCode natif en dépend (§5.10).

### Non-goals (v1)

- **NG1** : pas de changement de moteur en cours de Thread, comme le _handoff_ de contexte de T3 Code. Un Thread reste lié à un moteur et à un compte. Ça pourra venir plus tard.
- **NG2** : pas de « moteur maison » (boucle LLM propre à Chef). Chef orchestre des agents existants.
- **NG3** : pas de parité fonctionnelle totale. **Pi tourne en mode `auto` uniquement** : pas de mode `ask`, et pas d'extension Chef de confirmation (§5.5).
- **NG4** : pas de registre ACP téléchargeable en v1. On n'installe pas d'agents à la volée comme Zed : on détecte les binaires présents.
- **NG5** : pas de migration de sessions entre environnements, comme dans la RFC 0001 (NG2).

---

## 4. Ce que font les moteurs cibles

### 4.1 Tableau comparatif

|                         | Claude Code                                                                                                   | Codex                                                                    | OpenCode                                                                                                                                                    | Pi                                                                                                                                                                             | OMP (oh-my-pi)                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| **Surface native**      | SDK TS `@anthropic-ai/claude-agent-sdk` (lance le CLI en `stream-json`)                                       | `codex app-server` : JSON-RPC sur stdio, schéma généré                   | `opencode serve` : HTTP + SSE, client généré `@opencode/client` (Promise et Effect), SDK in-process `@opencode/sdk` 2.x                                     | `pi --mode rpc` : JSONL sur stdio, SDK Node `createAgentSession`                                                                                                               | `omp --mode rpc` (JSONL), SDK `@oh-my-pi/pi-coding-agent`                  |
| **ACP**                 | Adapter `@agentclientprotocol/claude-agent-acp` 0.94 (au-dessus du SDK, **licence « proprietary »**)          | Adapter `@agentclientprotocol/codex-acp` 2.2 (au-dessus de l'app-server) | **Natif** (`opencode acp`)                                                                                                                                  | Adapter **communautaire** `pi-acp` 0.0.34 (svkozak)                                                                                                                            | **Natif** (`omp acp`)                                                      |
| **Process**             | Un process par tour (`query()`), ou long si on passe en input streaming                                       | Un process par Thread (ou partagé), plusieurs threads par serveur        | **Serveur long, multi-sessions** (un par environnement)                                                                                                     | Un process par session                                                                                                                                                         | Un process par session                                                     |
| **Reprise**             | `resume: sessionId`, sessions rangées par cwd                                                                 | `thread/resume` (id de thread, rollouts dans `CODEX_HOME`)               | Les sessions vivent sur le serveur (DB OpenCode), reprise par `sessionID`                                                                                   | Fichiers de session, `switch_session {sessionPath}`, `fork`                                                                                                                    | ACP `loadSession`, `resumeSession`, `listSessions`, `unstable_forkSession` |
| **Permissions**         | `canUseTool` (callback), règles `settings.permissions`, `permissionMode` (default, plan, acceptEdits, bypass) | `approvalPolicy` (on-request…) + sandbox, requêtes `*/requestApproval`   | Config allow/ask/deny, events `permission.asked` / `permission.replied`                                                                                     | **Aucune par design** : Pi « does not ask for approval before every tool call » (`docs/security.md`). Seules des extensions peuvent demander (`extension_ui_request: confirm`) | ACP `session/request_permission`, plus `ask` (questions structurées)       |
| **Interrupt / steer**   | `interrupt()` / abort, steering possible en input streaming                                                   | `turn/interrupt`, steer **(à vérifier)**                                 | Endpoint d'abort, file d'entrée (`session.inbox.*`)                                                                                                         | `abort`, `steer`, `follow_up`                                                                                                                                                  | `session/cancel`, steer via RPC                                            |
| **Modèles**             | `supportedModels()`, effort `low…max`, fast mode                                                              | Liste via l'app-server **(à vérifier)**, `reasoning effort`              | Multi-fournisseur `provider/model`                                                                                                                          | Multi-fournisseur, `set_model {provider, modelId}`, `set_thinking_level`                                                                                                       | Plus de 60 fournisseurs, comme Pi                                          |
| **Auth**                | `claude auth status/login`, `CLAUDE_CONFIG_DIR`                                                               | Login ChatGPT ou clé API, `CODEX_HOME`                                   | `opencode auth` par fournisseur                                                                                                                             | Clés ou OAuth par fournisseur (`~/.pi/agent`) **(à vérifier)**                                                                                                                 | Comme Pi (`discoverAuthStorage`)                                           |
| **Usage / coût**        | `total_cost_usd`, tokens, fenêtres de quota (API _experimental_)                                              | Tokens, rate limits **(à vérifier)**                                     | Tokens et coût par message **(à vérifier)**                                                                                                                 | `get_session_stats`                                                                                                                                                            | Comme Pi, et module `stats`                                                |
| **Intégration retenue** | **Natif SDK** (l'existant, extrait)                                                                           | **Natif app-server** (repris de la PR #71)                               | **Natif `opencode serve`** (HTTP + SSE, client Effect officiel, un serveur partagé par environnement et par compte). Preset ACP `opencode acp` en **repli** | **RPC natif** (`pi --mode rpc`), **mode auto uniquement**, aucune approbation                                                                                                  | **ACP natif** (`omp acp`). Le RPC d'OMP n'est pas utilisé                  |

Sources lues :

- Pi : [`rpc-types.ts`](https://github.com/badlogic/pi-mono/blob/bdd9f0399d785189eb1920255e0a5a393bb389e3/packages/coding-agent/src/modes/rpc/rpc-types.ts), [`docs/rpc.md`](https://github.com/badlogic/pi-mono/blob/bdd9f0399d785189eb1920255e0a5a393bb389e3/packages/coding-agent/docs/rpc.md) et [`docs/security.md`](https://github.com/badlogic/pi-mono/blob/bdd9f0399d785189eb1920255e0a5a393bb389e3/packages/coding-agent/docs/security.md).
- OMP : [`modes/acp/acp-agent.ts`](https://github.com/can1357/oh-my-pi/blob/10b9b493f424933af884ae434f0cb96cd74b48fd/packages/coding-agent/src/modes/acp/acp-agent.ts) et [`modes/rpc/`](https://github.com/can1357/oh-my-pi/tree/10b9b493f424933af884ae434f0cb96cd74b48fd/packages/coding-agent/src/modes/rpc).
- OpenCode : [`packages/sdk/README.md`](https://github.com/anomalyco/opencode/blob/5c3891ec18487709a276459165f31f97bec0b869/packages/sdk/README.md) et [`packages/client/README.md`](https://github.com/anomalyco/opencode/blob/5c3891ec18487709a276459165f31f97bec0b869/packages/client/README.md). Le dépôt `sst/opencode` redirige vers `anomalyco/opencode`.
- Codex : la PR #71 et l'adapter T3 Code (§6).
- Registre ACP : `cdn.agentclientprotocol.com/registry/v1/latest/registry.json`.

### 4.2 ACP comme dénominateur commun ?

**ACP** ([Agent Client Protocol](https://github.com/zed-industries/agent-client-protocol), schéma [v1 `meta.json`](https://github.com/zed-industries/agent-client-protocol/blob/7aeaf471c737c4cd3eb87caa89bf06040c822ed0/schema/v1/meta.json)) est du JSON-RPC sur stdio.

- Côté agent : `initialize`, `authenticate`, `session/new|load|resume|list|close|delete`, `session/prompt`, `session/cancel`, `session/set_mode`, `session/set_config_option`.
- Côté client : `session/request_permission`, `session/update`, `fs/*`, `terminal/*`, `elicitation/*`.
- `SessionUpdate` couvre `agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update`, `plan`, `usage_update`, `current_mode_update`, `config_option_update`, `compaction_update`, etc.
- `ToolKind` vaut `read|edit|delete|move|search|execute|think|fetch|switch_mode|other`.
- Les options de permission sont `allow_once|allow_always|reject_once|reject_always`.
- `session/new` accepte des `mcpServers`, ce qui permet d'injecter l'outil `delegate` de Chef.
- La v2 est en alpha (`2.0.0-alpha.9`, 16 oct. 2026).

**Constat** : les cinq moteurs sont joignables en ACP, mais avec des niveaux de fidélité différents.

- Natif : OpenCode, OMP.
- Adapter officiel au-dessus de la surface native : Claude, Codex.
- Adapter communautaire 0.0.x : Pi.

Les projets matures (T3 Code, Vibe Kanban, Happy) font tous le **même choix** : _natif pour les moteurs phares, ACP pour la longue traîne_. Zed est l'exception, en tout-ACP, parce qu'il n'a pas besoin des quotas, des coûts ou de la reprise côté hôte.

**Décision** (tranchée, voir §9) :

1. Le schéma d'events normalisé de Chef **s'aligne sur le vocabulaire ACP** (`ToolKind`, options de permission, `plan`, `usage`). Un adapter ACP devient alors presque une identité, et les adapters natifs ont une cible claire.
2. On écrit **un adapter ACP générique**, qui couvre OMP et tout agent ACP (Gemini, Copilot, Cursor, Goose…) par simple configuration `{command, args, env}`. Il sert aussi de **repli pour OpenCode** (`opencode acp`).
3. On écrit des **adapters natifs** pour Claude (existant) et Codex (PR #71), où la fidélité compte : quotas, coût, plan mode, sous-agents, structured output. On en ajoute un pour **OpenCode** (`opencode serve`, plus riche que son mode ACP : multi-sessions, coût, inbox) et un pour **Pi**, car `pi-acp` est trop jeune.

---

## 5. Architecture proposée

### 5.1 Vue d'ensemble

```
apps/daemon
├─ conversations/                 (ex-ConversationManager, découpé)
│   ├─ RunService                 cycle de vie d'un Run, sérialisation, persistance
│   ├─ ApprovalBroker             approbations en attente, règles, auto-approbation
│   ├─ PromptAssembler            project-context, mentions, pièces jointes, skills
│   ├─ DelegationService          runs enfants (outil MCP `delegate`)
│   └─ EventProjector             EngineEvent → ConversationEvent (+ coalescing)
├─ engines/
│   ├─ Engine.ts                  interfaces, erreurs taguées, capacités
│   ├─ EngineEvent.ts             schéma normalisé (Effect Schema)
│   ├─ EngineRegistry.ts          Layer : kind → EngineDriver
│   ├─ EngineProcess.ts           supervision (spawn, stderr borné, kill d'arbre)
│   ├─ claude/                    ClaudeCodeDriver (SDK)
│   ├─ codex/                     CodexDriver (app-server JSON-RPC, repris de #71)
│   ├─ opencode/                  OpenCodeDriver (`opencode serve`, client @opencode/client/effect)
│   ├─ acp/                       AcpDriver générique (+ presets omp, opencode-acp en repli, gemini…)
│   ├─ pi/                        PiDriver (RPC JSONL)
│   └─ fake/                      FakeEngine scriptable (tests)
└─ accounts/                      AgentAccountManager générique (auth et usage par driver)
```

Le daemon de **chaque environnement** (RFC 0001) possède son `EngineRegistry`. Les moteurs, leurs binaires, leurs credentials et leurs sessions natives **restent sur l'environnement**. Le client ne voit que des statuts et des capacités.

### 5.2 L'interface (Effect 4, voir §5.10)

```ts
// engines/Engine.ts — esquisse, noms indicatifs
export const EngineKind = Schema.Literals(["claude-code", "codex", "opencode", "pi", "omp", "acp"]);

export interface EngineDriver {
  readonly kind: EngineKind;
  readonly displayName: string;
  /** Trouve le binaire et vérifie qu'il parle le contrat attendu (version min., sous-commande). */
  readonly detect: (env: EngineEnvironment) => Effect.Effect<EngineInstallation, EngineUnavailable>;
  /** Statut d'auth sans secret : loggedIn, méthode, identité, plan. */
  readonly authStatus: (account: ResolvedAccount) => Effect.Effect<EngineAuthStatus, EngineError>;
  readonly login?: (account: ResolvedAccount) => Stream.Stream<LoginStep, EngineError>; // URL → code → ok
  readonly models: (
    account: ResolvedAccount,
  ) => Effect.Effect<ReadonlyArray<EngineModel>, EngineError>;
  readonly usage?: (account: ResolvedAccount) => Effect.Effect<AgentAccountUsage, EngineError>; // quotas
  readonly capabilities: (installation: EngineInstallation) => EngineCapabilities;
  /** Ouvre (ou reprend) une session native. La durée de vie est celle du Scope. */
  readonly openSession: (
    input: OpenSessionInput,
  ) => Effect.Effect<EngineSession, EngineError, Scope.Scope>;
  /** Génération one-shot structurée (titre, rephrase, draft, message de commit). */
  readonly generate: (input: GenerateInput) => Effect.Effect<GenerateResult, EngineError>;
}

export interface EngineSession {
  /** Flux unique, fini à la fermeture du Scope. Ne fait jamais `throw` : les erreurs sont typées. */
  readonly events: Stream.Stream<EngineEvent, EngineError>;
  readonly startTurn: (input: TurnInput) => Effect.Effect<TurnHandle, EngineError>;
  readonly interrupt: (turn: TurnHandle) => Effect.Effect<void, EngineError>;
  readonly respond: (
    requestId: EngineRequestId,
    response: EngineResponse,
  ) => Effect.Effect<void, EngineError>;
  readonly steer?: (turn: TurnHandle, message: TurnMessage) => Effect.Effect<void, EngineError>;
  readonly setOptions?: (options: EngineRunOptions) => Effect.Effect<void, EngineError>; // modèle, effort, mode
  /** Jeton de reprise à persister (sessionId Claude, threadId Codex, chemin de session Pi…). */
  readonly resumeToken: Effect.Effect<Option.Option<ResumeToken>>;
}

export interface OpenSessionInput {
  readonly threadId: ThreadId;
  readonly account: ResolvedAccount; // env, config dir, binaire, launchArguments
  readonly workspace: {
    cwd: string;
    additionalDirectories: ReadonlyArray<string>;
    protected: ReadonlyArray<string>;
  };
  readonly options: EngineRunOptions; // modèle, effort, mode (default|plan), fast
  readonly resume: Option.Option<ResumeToken>;
  readonly mcpServers: ReadonlyArray<McpServerSpec>; // ex. l'outil `delegate` de Chef
  readonly systemPrompt?: string;
  readonly allowedTools?: ReadonlyArray<ToolKind | string>;
}
```

Choix de design :

- **Le Scope remplace `AbortSignal`, `stop()` et `cleanup`.** Fermer le Scope tue l'arbre de process via `EngineProcess`. Les finaliseurs Effect garantissent l'ordre (refus des approbations en attente, interruption du tour, kill), à la place des `Promise` et `addEventListener("abort")` de `claude.ts:83-115`.
- **Un flux d'events plus des commandes**, et non des callbacks. Les approbations arrivent comme un event `approval.requested` avec un `requestId`, et on y répond par `respond()`. L'adapter garde en interne un `Deferred` par requête (pour `canUseTool` côté Claude, ou les requêtes JSON-RPC Codex/ACP). C'est la forme de T3 Code (`runtime_request.updated` + `respondToRuntimeRequest`), et elle convient à une approbation qui vient **d'un autre client** (mobile, RFC 0001).
- **`ResumeToken` est opaque** : `{ engine, value, cwd? }`. Ça remplace `harness_session_id` et `harness_session_cwd`. Le cwd n'est obligatoire que pour les moteurs dont la capacité `session.resumeRequiresCwd` est vraie (Claude).
- **`generate()` remplace les quatre copies** de `rephrase.ts`, `draft-assistant.ts`, `commit-message.ts` et `generateTitle`. Il prend un `kind` (`title | rephrase | draft | commit-message`), ce qui corrige au passage l'attribution d'usage (§2.3, point 6).
- **Erreurs taguées** (`Schema.TaggedError`) : `EngineUnavailable`, `EngineAuthRequired`, `EngineProtocolError`, `EngineCrashed {exitCode, stderrTail}`, `EngineLimitReached {resetsAt}`, `EngineOptionUnsupported {option}`, `EngineTurnFailed`. Le handler `index.ts` mappe ces erreurs vers des messages UI, sans allowlist dupliquée.

### 5.3 Capacités

C'est la version réduite du modèle de T3 Code (plus de 60 booléens) et de `HarnessCapabilities` de Sculptor. Les capacités sont **calculées par le driver** à partir de la version installée, et parfois du modèle.

```ts
export const EngineCapabilities = Schema.Struct({
  session: Schema.Struct({
    resume: Schema.Boolean,
    resumeRequiresCwd: Schema.Boolean,
    fork: Schema.Boolean,
    list: Schema.Boolean,
    process: Schema.Literals(["per-turn", "per-session", "shared-server"]),
  }),
  turns: Schema.Struct({ interrupt: Schema.Boolean, steer: Schema.Boolean, queue: Schema.Boolean }),
  streaming: Schema.Struct({
    text: Schema.Boolean,
    reasoning: Schema.Boolean,
    toolInput: Schema.Boolean,
  }),
  approvals: Schema.Struct({
    enforcement: Schema.Literals(["native", "none"]), // Pi = "none" (décision : mode auto uniquement)
    command: Schema.Boolean,
    fileEdit: Schema.Boolean,
    questions: Schema.Boolean,
    planMode: Schema.Boolean,
  }),
  options: Schema.Struct({
    modelSelection: Schema.Boolean,
    effort: Schema.Boolean,
    fastMode: Schema.Boolean,
    autoCompactWindow: Schema.Boolean,
  }),
  usage: Schema.Struct({
    tokens: Schema.Boolean,
    cost: Schema.Literals(["engine", "none"]),
    quotaWindows: Schema.Boolean,
  }),
  tools: Schema.Struct({
    mcpInjection: Schema.Boolean,
    structuredOutput: Schema.Boolean,
    images: Schema.Boolean,
    restrictTools: Schema.Boolean,
  }),
});
```

- Les capacités sont exposées dans le `Snapshot`, au niveau de chaque compte agent. Elles le sont aussi dans le `hello` de la RFC 0001 (`capabilities.engines: [{ kind, version, available, capabilities }]`).
- Côté renderer, on les lit **uniquement par des accesseurs** (`engineSupports(account, "approvals.questions")`), sur le modèle de la règle lint de Sculptor [`no-direct-harness-capability-read`](https://github.com/imbue-ai/sculptor/blob/5ebd30f0a373b785e7bc97181d2ea1212545bc8b/ratchets/regex/no-direct-harness-capability-read.toml). Un champ mal orthographié ne doit pas pouvoir « ouvrir » une porte par erreur.
- Les **effort levels** et le **fast mode** ne sont plus des enums du domaine. Ils sont annoncés par modèle : `EngineModel { id, name, effortLevels: string[], defaultEffort?, fastMode: boolean }`. `EffortLevel` devient un `string` validé contre le modèle.

### 5.4 Schéma d'events normalisé (interne au daemon)

`EngineEvent` est le contrat **adapter → orchestrateur**. Il n'est pas persisté tel quel : l'`EventProjector` le traduit en `ConversationEvent` (persisté, protocole).

| `EngineEvent`                         | Champs principaux                                                                                                                                                               | → `ConversationEvent`                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `session.ready`                       | `resumeToken`, `nativeSessionId`                                                                                                                                                | persiste le `ResumeToken` (pas d'event client)                                                     |
| `turn.started`                        | `turnId`                                                                                                                                                                        | `run-status: running`                                                                              |
| `message.delta` / `message.completed` | `messageId`, `text`                                                                                                                                                             | `message-start/delta/end` (coalescé, §5.6)                                                         |
| `reasoning.delta`                     | `messageId`, `text`                                                                                                                                                             | `thinking-delta`                                                                                   |
| `tool.updated`                        | `callId`, `kind: ToolKind` (vocabulaire ACP), `title`, `status: pending/running/completed/failed`, `operation {command?, path?, pattern?, url?}`, `nativeName`, `raw?: unknown` | `tool-activity` (enrichi de `kind` et `title`)                                                     |
| `approval.requested`                  | `requestId`, `action: command/file-edit/tool/question/plan`, `options` (allow_once, allow_always, reject…), `questions?`, `plan?`, `nativeName`                                 | `approval-requested` (typé, plus de JSON string) + `run-status: awaiting-approval`                 |
| `plan.updated`                        | `entries[{content, status}]` (ACP `plan`)                                                                                                                                       | nouveau `plan-updated`                                                                             |
| `usage.reported`                      | `tokens{input, output, cacheRead?, cacheWrite?}`, `costUsd?`, `cumulative: boolean`                                                                                             | `run-usage` (le flag `cumulative` remplace l'hypothèse « max par session » de `spending.ts:21-38`) |
| `limits.updated`                      | `windows[{id, label, utilization, resetsAt}]`, `blocked: boolean`                                                                                                               | snapshot compte, plus `run-status: failed {reason: limit}` (PR #70)                                |
| `notice`                              | `level`, `text`                                                                                                                                                                 | `run-notice` (nouveau, non bloquant)                                                               |
| `turn.completed`                      | `status: completed/interrupted/failed`, `error?`                                                                                                                                | `run-status` terminal                                                                              |
| `generation.started`                  | `kind`                                                                                                                                                                          | remplace la sentinelle `onUsage(null)` (`claude.ts:389`)                                           |

Règles :

- Un adapter **n'invente pas d'ids** quand le moteur en fournit (`callId` = id natif). Il les génère de façon stable sinon, avec un compteur par session.
- `raw` est optionnel, borné à 64 KiB et **jamais persisté par défaut** (mode debug seulement). C'est la « soupape » pour ce qui n'est pas encore normalisé.
- **Le protocole ne voit jamais de types natifs.** Le seul champ moteur dans `ConversationEvent` est `nativeName`, purement informatif.

### 5.5 Approbations et politique

- `ApprovalBroker` (extrait de `conversations.ts:336-427` et `1011-1083`) reçoit les `approval.requested` de **tous** les moteurs. Il applique `approvalMode` et les `approval_rules` (inchangées, puisqu'elles ne voient déjà que `command | file-edit`), puis émet l'event client ou répond directement par `session.respond`.
- La table des « outils qui demandent » (`chefAskTools`, `claude.ts:51`) quitte le code générique. Chaque adapter mappe son vocabulaire vers `action.kind`.
  - Claude : `Bash` → `command`, `Edit/Write` → `file-edit`.
  - Codex : `commandExecution` → `command`, `fileChange` → `file-edit`.
  - ACP : `ToolKind execute` → `command`, `edit/delete/move` → `file-edit`.
- **Moteurs sans approbations (Pi)** : le driver Pi déclare `approvals = { enforcement: "none", command: false, fileEdit: false, questions: false, planMode: false }`. Le daemon **refuse** `approvalMode: "ask"` et `mode: "plan"` pour ces comptes (erreur typée `EngineOptionUnsupported`). L'UI ne propose que le mode `auto`, avec un avertissement explicite (« Pi exécute les outils sans demander »). **Hors scope, décision du propriétaire** : une extension Pi fournie par Chef qui intercepterait les outils via `extension_ui_request: confirm`. Sur un environnement joignable à distance (RFC 0001), le défaut « ask » de la RFC 0001 (Q7) ne s'applique donc pas à Pi, et l'UI doit le dire.
- Correction de sécurité (§2.3, point 15) : les chemins protégés (checkouts originaux en mode worktree) deviennent une règle **appliquée par le broker même en mode auto**, pour les moteurs qui exposent le chemin dans l'action. On ne compte plus sur le prompt.

### 5.6 Projection, coalescing et persistance

- L'`EventProjector` **coalesce** les deltas de texte et de réflexion, par exemple avec une fenêtre de 50 ms ou 4 KiB, avant `appendConversationEvent`. On passe d'une transaction par token à quelques transactions par seconde (§2.3, point 11). T3 Code fait la même chose avec `ProviderTextDeltaCoalescer.ts`.
- L'ordre **« persister puis publier »** reste inchangé, puisque la RFC 0001 en dépend pour le replay.
- Les events `tool.updated` à transitions répétées ou arrière sont filtrés **une seule fois**, dans le projector. Aujourd'hui ce filtrage vit dans `claude.ts:162-200`.

### 5.7 Registre et configuration

- `EngineRegistry` est un `Layer` qui fournit `Map<EngineKind, EngineDriver>`. Les drivers ACP sont **instanciés depuis une config** :

  ```ts
  { kind: "acp", id: "opencode-acp", displayName: "OpenCode (ACP, repli)", command: "opencode", args: ["acp"], env: {} }
  { kind: "acp", id: "omp",      displayName: "OMP",      command: "omp",      args: ["acp"], env: {} }
  { kind: "acp", id: "gemini",   displayName: "Gemini",   command: "gemini",   args: ["--acp"] }
  ```

  Ce sont des presets livrés par Chef. L'utilisateur peut ajouter un agent ACP custom, comme `agent_servers` dans Zed. Le preset `opencode-acp` n'est proposé que si le driver OpenCode natif est indisponible (API non reconnue, §5.10) ou si l'utilisateur le choisit explicitement.

- On garde le principe de T3 Code « **deux instances d'un même driver ne partagent aucun état mutable** » : deux comptes Claude, c'est deux instances.
- Ce qui est propre au moteur (`autoCompactWindow`, `launchArguments`, variable de config dir) passe dans un `configSchema` **par driver**, stocké en JSON dans `agent_accounts.engine_config`. Il n'y a plus de colonnes Claude dans les tables génériques.
- Détection et auth :
  - `harnesses.ts` devient l'implémentation par défaut de `detect` (PATH plus répertoires connus, `--version`). Chaque driver vérifie **le contrat**, pas seulement la présence : Codex doit avoir `app-server`, un agent ACP doit répondre à `initialize`, Pi doit accepter `--mode rpc`.
  - Le résultat est **mis en cache** (clé : chemin, mtime, version) au lieu d'être recalculé à chaque tour (§2.3, point 13).
  - Variables de profil par moteur : `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, et pour OpenCode, Pi et OMP **(à vérifier)**. Le multi-comptes n'est ouvert à un moteur que si son driver déclare `supportsProfiles`.

### 5.8 Supervision des process (`EngineProcess`)

C'est un service unique, qui reprend `processes.ts` et la partie spawn de `claude.ts:318-348` :

- spawn détaché en groupe de process, `GIT_*` retirées (une seule implémentation), `NO_COLOR` ;
- **stderr dans un ring buffer** de 8 KiB, joint à `EngineCrashed` ;
- framing JSONL et JSON-RPC partagé entre Codex, ACP et Pi. Le découpage se fait sur LF uniquement, comme le note l'adapter Pi de T3 : `readline` coupe aussi sur U+2028 ;
- finaliseur de Scope : `terminateTree` (SIGSTOP, SIGKILL, SIGCONT), avec un délai de grâce ;
- **reaper d'inactivité** pour les process `per-session` (Pi, ACP, Codex), qu'on ferme après N minutes sans tour. Comme la session est reprenable, on la rouvre au besoin. C'est essentiel sur un VPS (RFC 0001) ;
- pour un `shared-server` (OpenCode natif) : un serveur par environnement et par compte, avec healthcheck et redémarrage (§5.10).

### 5.9 Impact protocole et base

**Protocole** (`packages/protocol`). Les changements sont additifs, sauf indication contraire :

- `AgentAccount` gagne `engine: EngineKind`, `capabilities` et `models[].effortLevels`.
- `StartConversationCommand` et `SendMessageCommand` gardent `model`, `effort` (devenu `string`), `fastMode` et `planMode`, renommé `mode: "default" | "plan"` (on garde l'alias en lecture pendant une version). Le daemon **valide ces options contre les capacités** et renvoie une erreur typée si l'option n'est pas supportée.
- `approval-requested` : on ajoute `action` (typé), `options` et `nativeName`. On garde `toolName` et `input` pendant la transition, puis on les supprime.
- `respond-approval` : on ajoute `optionId` (`allow_once`, `allow_always`…), qui correspond aux options ACP.
- Nouveaux events : `plan-updated` et `run-notice`.

**Base** (`packages/database`), via une migration `user_version` 5 :

- On reconstruit `agent_accounts` sans `CHECK (harness_id IN ('claude','codex'))`. `harness_id` devient `engine` en texte libre, validé par le registre. On ajoute `engine_config TEXT` (JSON).
- `threads.harness_session_id` et `harness_session_cwd` sont remplacés par `resume_token TEXT` (JSON `{engine, value, cwd?}`). Les données existantes sont migrées.
- `threads.effort`, `fast_mode` et `plan_mode` restent, sans `CHECK` sur l'enum Claude.
- `rephrase_usage` devient `generation_usage(kind, …)`, ce qui corrige le §2.3, point 6.
- On ajoute un index sur `conversation_events(json_extract(event,'$.type'))`, ou une colonne `type` dénormalisée, pour les scans d'analytics.

### 5.10 OpenCode natif (`opencode serve`)

- **Transport** : le driver lance `opencode serve --hostname 127.0.0.1 --port 0` via `EngineProcess`, lit l'URL annoncée sur stdout (même approche que Vibe Kanban, `opencode.rs:95`), puis parle HTTP + SSE avec le **client Effect officiel** `@opencode/client/effect`. C'est le client généré depuis l'`HttpApi` d'OpenCode, qui demande Effect 4. Auth : HTTP Basic, avec un mot de passe aléatoire par serveur passé par l'environnement **(à vérifier)**. Le serveur n'écoute que sur le loopback.
- **Cycle de vie (`shared-server`)** : **un serveur par environnement et par compte**, partagé par tous les Threads OpenCode de ce compte. Chaque Thread est une session OpenCode (`sessionID` = `ResumeToken`). Le serveur est démarré à la première session et arrêté par le reaper d'inactivité quand plus aucune session n'est active.
- **Healthcheck et redémarrage** : un ping périodique (endpoint d'info serveur) et la surveillance du flux SSE. Si le flux ne délivre plus d'events, c'est l'équivalent du `OpenCode2SilentStreamError` de T3. Dans ce cas, on redémarre le serveur avec backoff exponentiel plafonné, on rouvre l'abonnement SSE et on **réconcilie** les sessions actives par lecture de leur état. Un tour en cours au moment du crash est marqué `interrupted`, avec reprise possible par follow-up, comme au redémarrage du daemon.
- **Permissions** : les events `permission.asked` deviennent `approval.requested`, et `respond()` envoie la réponse au serveur (`permission.replied`). Les règles par défaut sont injectées en `ask` pour `bash` et `edit`, pour que le `ApprovalBroker` de Chef reste la source de décision.
- **Risque de churn de l'API v2.** L'API HTTP d'OpenCode bouge vite : T3 Code maintient deux adapters (v1 et v2), et le dépôt a migré vers `anomalyco/opencode`. Atténuation :
  1. **Version épinglée** : Chef déclare une plage OpenCode supportée (par exemple `>=2.1 <2.2`) et épingle `@opencode/client` sur la même version mineure.
  2. **Détection dans `detect`** : `opencode --version` et lecture de l'info serveur au démarrage. Hors plage, on renvoie `EngineUnavailable { reason: "unsupported-api", found, supported }`, et l'UI propose le preset `opencode-acp`.
  3. **Fixtures enregistrées** par version supportée (SSE et réponses HTTP), rejouées en CI. Une montée de version d'OpenCode passe par une PR qui régénère les fixtures.
  4. **Le repli ACP reste testé en CI** (même suite de contrat), pour qu'il soit réellement utilisable le jour où l'API native casse.

### 5.11 Pi et OMP

- **Pi** (`pi --mode rpc`, JSONL) : un process par session.
  - Mapping : `prompt` démarre un tour, `steer` / `follow_up` pour le steering, `abort` pour l'interruption, `set_model {provider, modelId}` et `set_thinking_level` pour les options, `get_session_stats` pour l'usage.
  - Reprise : `switch_session {sessionPath}`, avec le chemin du fichier de session comme `ResumeToken`.
  - Capacités : `approvals.enforcement = "none"` (§5.5).
  - Les `extension_ui_request` éventuels (venant d'extensions installées par l'utilisateur) sont annulés avec `cancelled: true`, et un event `notice` les signale. Chef n'affiche pas de dialogue Pi.
- **OMP** (`omp acp`) : un preset de l'adapter ACP générique, avec `session/request_permission` (approbations natives), `loadSession` / `resumeSession` pour la reprise et `listSessions`. Le RPC d'OMP (`omp --mode rpc`) n'est **pas** utilisé.
- **Divergence des RPC** : OMP est un fork de Pi, mais son RPC a évolué séparément (couche `rpc-compat.ts`, frames et sous-agents propres). Réutiliser le driver Pi pour OMP casserait à chaque version de l'un ou l'autre. Les deux drivers ne partagent que le framing JSONL d'`EngineProcess`.

---

## 6. Ce que font les solutions open-source

J'ai lu le code des projets suivants. Les liens sont épinglés sur le commit lu.

### 6.1 T3 Code (pingdotgg/t3code), la référence la plus proche (TypeScript et Effect)

- **Interface** : [`ProviderAdapter.ts`](https://github.com/pingdotgg/t3code/blob/f9dd25914dbd5f061f2685965bcbe2db8cfb912e/packages/provider-core/src/server/ProviderAdapter.ts) définit `ProviderAdapterV2SessionRuntime` : `ensureThread`, `resumeThread`, `startTurn`, `steerTurn`, `interruptTurn`, `respondToRuntimeRequest`, `events: Stream<ProviderAdapterV2Event>`, et en option `compactThread`, `stopSubagent`, `injectHistory`, `rollback` et `fork`. Les erreurs sont des `Schema.TaggedError` par opération.
- **Driver et instances** : [`driver.ts`](https://github.com/pingdotgg/t3code/blob/f9dd25914dbd5f061f2685965bcbe2db8cfb912e/packages/provider-core/src/server/driver.ts) est une factory `create(config) → ProviderInstance { orchestrationAdapter, textGeneration, auth, usage }`, avec `configSchema` par driver. Contrat : « deux `create` ne partagent aucun état mutable ». Il n'y a **pas de Context tag par driver**, car il faut plusieurs instances.
- **Capacités** : [`orchestrationV2.ts:328`](https://github.com/pingdotgg/t3code/blob/f9dd25914dbd5f061f2685965bcbe2db8cfb912e/packages/contracts/src/orchestrationV2.ts#L328) en déclare une soixantaine, regroupées (`sessions`, `turns`, `streaming`, `tools`, `approvals`, `planning`, `subagents`, `context`, `checkpointing`, `identity`, `runtimePolicy.enforcement: native | client-boundary`).
- **Événements** : une union normalisée d'upserts d'entités (`message.updated`, `turn_item.updated`, `runtime_request.updated`, `plan.updated`, `turn.terminal`…). `command_output.delta` n'est **jamais persisté**.
- **Moteurs** : un paquet par fournisseur (`provider-pi` en RPC, `provider-opencode` avec ses adapters v1 et v2 et son client Effect généré, `provider-acp` et `provider-acp-registry` génériques, `effect-codex-app-server` avec un schéma Codex généré). Claude et Codex sont en natif (`apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts`, `CodexAdapterV2.ts`).
- **Tests** : des fixtures de replay enregistrées (`testkit/fixtures/*/claude_transcript.ndjson`) et un `ProviderReplayHarness.ts`.
- **Limite** : l'ensemble est très lourd (l'adapter ACP fait environ 8 500 lignes, OpenCode environ 4 000). La surface (sous-agents, checkpoints, handoff) dépasse nos besoins v1.

### 6.2 Vibe Kanban (BloopAI/vibe-kanban), en Rust

- **Interface** : trait `StandardCodingAgentExecutor` ([`executors/mod.rs:222`](https://github.com/BloopAI/vibe-kanban/blob/d5cbb5380fa0b32e98ef9b8d987f63decce4be3a/crates/executors/src/executors/mod.rs#L222)), dispatché par `enum_dispatch` sur `CodingAgent`. Il expose `spawn`, `spawn_follow_up(session_id, reset_to_message_id)`, `normalize_logs`, `use_approvals`, `get_availability_info`, `discover_options` et `get_preset_options`. Les capacités sont minimales : `SessionFork`, `SetupHelper`, `ContextUsage`.
- **Normalisation** : [`logs/mod.rs`](https://github.com/BloopAI/vibe-kanban/blob/d5cbb5380fa0b32e98ef9b8d987f63decce4be3a/crates/executors/src/logs/mod.rs#L73) définit `NormalizedEntryType` (UserMessage, AssistantMessage, ToolUse, Thinking, ErrorMessage, TokenUsageInfo…) et un **`ActionType` typé** (`FileRead`, `FileEdit`, `CommandRun`, `Search`, `WebFetch`, `Tool`…). Les logs bruts sont stockés, puis normalisés **après coup** par un processeur par moteur.
- **Processus** : `SpawnedChild { child: AsyncGroupChild, exit_signal, cancel: CancellationToken }`. C'est un groupe de process, avec annulation douce puis kill.
- **Moteurs** : Claude via son protocole de contrôle (`executors/claude/protocol.rs`), Codex en JSON-RPC (`codex/jsonrpc.rs`), OpenCode via `opencode serve --port 0` et parsing de « listening on » ([`opencode.rs:95`](https://github.com/BloopAI/vibe-kanban/blob/d5cbb5380fa0b32e98ef9b8d987f63decce4be3a/crates/executors/src/executors/opencode.rs#L95)) avec des permissions injectées par `OPENCODE_PERMISSION`. Gemini, Qwen et Copilot passent par un `AcpAgentHarness` partagé (`executors/acp/harness.rs`). On y trouve aussi un `qa_mock.rs` pour les tests.
- **Approbations** : un trait `ExecutorApprovalService` (`approvals.rs`), injecté dans l'exécuteur.

### 6.3 Crystal (stravu/crystal), déprécié en février 2026 au profit de Nimbalyst

- **Interface** : un _template method_ `AbstractCliManager extends EventEmitter` ([`AbstractCliManager.ts:64`](https://github.com/stravu/crystal/blob/1e18e0bc981225f75b5226f82a300fa741970c6f/main/src/services/panels/cli/AbstractCliManager.ts#L64)). On y trouve `buildCommandArgs`, `parseCliOutput(data) → CliOutputEvent[]`, `startPanel`, `continuePanel(conversationHistory)` et `restartPanelWithHistory`.
- **Reprise** : `--resume <claudeSessionId>` (`claudeCodeManager.ts:113`).
- **Leçon** : c'est le modèle « wrapper de CLI » (lancer le binaire, parser stdout), celui d'aider et de ses semblables. Les events sont des strings via `EventEmitter`, sans typage, et chaque moteur re-parse sa sortie texte. **À éviter.**

### 6.4 Zed et l'écosystème ACP

- **Interface** : le trait `AgentServer` ([`crates/agent_servers/src/agent_servers.rs`](https://github.com/zed-industries/zed/blob/main/crates/agent_servers/src/agent_servers.rs)) expose `connect() → AgentConnection`, `agent_id`, plus les modes et options par défaut. Toute la sémantique est dans ACP. Depuis [zed#50094](https://github.com/zed-industries/zed/pull/50094) (février 2026), **tous les agents intégrés passent par le registre ACP**. `custom.rs` n'injecte que des variables d'env propres au fournisseur (`ANTHROPIC_API_KEY=""`, `CODEX_API_KEY`, `GEMINI_API_KEY`).
- **Adapters** : [`claude-agent-acp`](https://github.com/agentclientprotocol/claude-agent-acp/blob/a1d0eeeaad3d67a0765f4b89e3d81c1af6ca0dbb/src/acp-agent.ts) enveloppe `@anthropic-ai/claude-agent-sdk` 0.3.303. `codex-acp` a été **déplacé** vers `agentclientprotocol/codex-acp` et reconstruit sur l'app-server Codex.
- **Tests** : `FakeAcpAgentServer` et `connect_fake_acp_connection` (test-support).
- **Leçon** : ACP suffit à un éditeur. Il ne transporte pas les quotas d'abonnement, le coût en USD ni le structured output, qu'il faut gérer à côté.

### 6.5 Happy (slopus/happy), CLI plus mobile

- **Interface** : [`AgentBackend`](https://github.com/slopus/happy/blob/b99e7f83a4162b2ab6ed999fafa2398f9cc1d237/packages/happy-cli/src/agent/core/AgentBackend.ts#L104) expose `startSession`, `sendPrompt`, `cancel`, `onMessage`, `respondToPermission`, avec `transport: "acp" | natif`. Un `AgentRegistry.register(id, factory)` complète le tout.
- **Moteurs** : Claude en natif (`happy-cli/src/claude/claudeRemote.ts`, local et distant), Codex en natif, Gemini et les autres via `agent/acp/AcpBackend.ts`.
- **Protocole** : un **protocole « fil »** minimal et versionné pour le mobile ([`happy-wire/src/sessionProtocol.ts`](https://github.com/slopus/happy/blob/b99e7f83a4162b2ab6ed999fafa2398f9cc1d237/packages/happy-wire/src/sessionProtocol.ts)), avec `text`, `tool-call-start/end`, `file`, `turn-start/end`, `start/stop`, distinct du format natif de chaque moteur.
- **Leçon** : c'est exactement notre séparation « events moteur → protocole client stable », qui est utile pour le mobile de la RFC 0001.

### 6.6 Sculptor (imbue-ai/sculptor), en Python, avec Claude et Pi

- **Registre** : [`harness_registry.py`](https://github.com/imbue-ai/sculptor/blob/5ebd30f0a373b785e7bc97181d2ea1212545bc8b/sculptor/sculptor/agents/harness_registry.py) est **le seul module** qui nomme les harness concrets. Il fait un `match` exhaustif (`assert_never`) entre la config et le harness, puis entre la config et l'agent.
- **Capacités** : [`HarnessCapabilities`](https://github.com/imbue-ai/sculptor/blob/5ebd30f0a373b785e7bc97181d2ea1212545bc8b/sculptor/sculptor/interfaces/agents/harness.py#L57) compte 15 booléens (`supports_session_resume`, `supports_interruption`, `supports_model_selection`, `supports_fast_mode`, `supports_compaction`…). Les capacités « méthode » restent sur l'ABC.
- **Pi** : intégré avec des extensions TS injectées (`pi_agent/extensions/sculptor_backchannel.ts`, `sculptor_subagent.ts`).
- **Hygiène** : un « ratchet » lint interdit la lecture directe des capacités côté front.

### 6.7 Conductor

Conductor est en **source fermée** : pas de code à lire. D'après ses docs et sa FAQ (Sculptor se compare à lui), il fait tourner Claude Code et Codex en worktrees parallèles. Il n'apporte rien de vérifiable sur la couche adapter.

### 6.8 Synthèse

| Projet          | Forme de l'interface                                | Normalisation                                                 | Processus                              | Reprise                          | Permissions                                | Moteurs natifs / ACP                                         |
| --------------- | --------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------- | -------------------------------- | ------------------------------------------ | ------------------------------------------------------------ |
| **T3 Code**     | Driver → Instance → SessionRuntime (Effect, Stream) | Union d'upserts d'entités, très riche                         | Scope Effect, process group            | `resumeThread` et snapshot natif | `runtime_request` + respond, `enforcement` | Claude, Codex, Pi, OpenCode natifs, plus ACP générique       |
| **Vibe Kanban** | Trait plus `enum_dispatch`                          | Logs bruts puis `NormalizedEntry` + `ActionType` a posteriori | Group child + CancellationToken        | `spawn_follow_up(session_id)`    | Service injecté                            | Claude, Codex, OpenCode natifs, Gemini, Qwen, Copilot en ACP |
| **Crystal**     | Classe abstraite + EventEmitter                     | Parsing stdout par moteur                                     | Process CLI                            | `--resume`                       | Serveur MCP de permission                  | CLI wrappers                                                 |
| **Zed**         | `AgentServer::connect` → ACP                        | ACP natif                                                     | Process ACP                            | `session/load`                   | ACP `request_permission`                   | Tout ACP (registre)                                          |
| **Happy**       | `AgentBackend` + registre                           | Protocole fil mobile                                          | Process par session                    | Natif                            | `respondToPermission`                      | Claude, Codex natifs, autres en ACP                          |
| **Sculptor**    | ABC `Harness` + registre exhaustif                  | Propre à chaque harness                                       | Process par tâche, conteneur optionnel | `supports_session_resume`        | Par harness                                | Claude, Pi natifs, plus « terminal agents »                  |

### 6.9 Ce qu'on emprunte, et pourquoi

| Pattern                                                                                        | Origine                                                                                           | Pourquoi pour Chef                                                                                                                 |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Driver factory → instances sans état partagé, `configSchema` par driver                        | T3 Code                                                                                           | Le multi-comptes existe déjà (profils Claude). Ça évite les singletons, et c'est déjà en Effect.                                   |
| Session = `Stream` d'events + commandes, erreurs taguées par opération, durée de vie = `Scope` | T3 Code                                                                                           | Ça remplace la closure de 500 lignes et les `AbortSignal` manuels. L'approbation passe par un `requestId` et peut venir du mobile. |
| Natif pour les moteurs phares, **ACP générique pour le reste**                                 | T3, VK, Happy                                                                                     | Ça garde la fidélité (quotas, coût, plan) là où elle compte. Ajouter OpenCode, OMP, Gemini ou Copilot ne coûte qu'une config.      |
| Vocabulaire ACP (`ToolKind`, options de permission, `plan`) dans **notre** schéma              | ACP / Zed                                                                                         | Un adapter ACP devient quasi trivial. On suit un standard au lieu d'inventer.                                                      |
| `ActionType` typé pour les outils (FileRead, FileEdit, CommandRun, Search…)                    | Vibe Kanban                                                                                       | Ça supprime le JSON string dans `approval-requested` et le re-parsing côté UI.                                                     |
| Capacités booléennes **groupées et réduites** (15 à 25), lues par accesseurs uniquement        | Sculptor, T3 (réduit)                                                                             | L'UI n'a plus à supposer Claude, et la règle lint évite les portes ouvertes par faute de frappe.                                   |
| `enforcement: native \| none` pour les permissions                                             | T3 (`runtimePolicy.enforcement`)                                                                  | C'est honnête pour Pi : on n'affiche pas un mode `ask` qui ne protège rien.                                                        |
| Registre comme **seul** module qui nomme les drivers, avec `match` exhaustif                   | Sculptor                                                                                          | Ça supprime les `if harness === "claude"` dispersés (§2.3, point 3).                                                               |
| Coalescing des deltas avant persistance                                                        | T3 (`ProviderTextDeltaCoalescer`)                                                                 | Ça règle la write amplification SQLite (§2.3, point 11), ce qui est important à distance.                                          |
| Fixtures de replay enregistrées + faux moteur scriptable                                       | T3 (`ProviderReplayHarness`), VK (`qa_mock`), Zed (`FakeAcpAgentServer`), Sculptor (`HelloAgent`) | Tests déterministes sans credentials en CI. Chef a déjà `controlled-claude.mjs`.                                                   |
| Protocole client stable, distinct des events moteur                                            | Happy (`happy-wire`)                                                                              | C'est la condition du client mobile de la RFC 0001.                                                                                |

**Ce qu'on n'emprunte pas** :

- Le parsing de stdout façon Crystal et aider, trop fragile.
- La richesse complète de T3 (sous-agents, checkpoints, handoff entre fournisseurs), hors scope v1.
- Le tout-ACP de Zed, qui ferait perdre les quotas Claude, le structured output et la licence « proprietary » de `claude-agent-acp`.
- La normalisation _a posteriori_ de VK : on normalise **en ligne**, parce que le replay de la RFC 0001 rejoue des `ConversationEvent` déjà normalisés.

---

## 7. Plan de migration (une PR par étape)

Chaque étape passe la CI (lint, typecheck, tests daemon et e2e desktop) et **ne casse pas** les threads existants.

1. **Extraire l'adapter Claude derrière l'interface, sans changement de comportement** (encore en Effect 3).
   - Créer `engines/Engine.ts` (types, erreurs taguées) et `engines/claude/ClaudeCodeDriver.ts`. Ce dernier **enveloppe** `runClaude` tel quel : il adapte les callbacks en `Stream<EngineEvent>` via `Queue`, et `canUseTool` en `approval.requested` + `Deferred`.
   - `runAgent` devient `EngineRegistry.get(kind).openSession(...)`. `ConversationManager` consomme un adaptateur de compatibilité qui rétablit les callbacks actuels.
   - Ni le protocole ni la base ne changent. Les tests existants (`controlled-claude`) doivent passer sans modification.
   - **Livrable clé** : un test « golden » qui fige les `ConversationEvent` produits par les fixtures Claude. Il sert de filet pour l'étape 2.
2. **Migration vers Effect 4** (aucun changement de comportement, voir « Étape Effect 4 » ci-dessous).
3. **`EventProjector` et consommation du `Stream`.** `ConversationManager` consomme `EngineEvent` directement. On ajoute `generation.started` (fin de la sentinelle `onUsage(null)`) et le coalescing des deltas, puis on supprime la duplication run principal / run enfant (`conversations.ts:1327-1340` et `1479-1493`).
4. **`EngineProcess` et nettoyage de `claude.ts`.**
   - Supervision commune (spawn, stderr borné, kill d'arbre, strip `GIT_*` unique, framing JSONL/JSON-RPC, mode `shared-server`).
   - Découpage de `runClaude` en `ClaudeSession`, avec un mapper de messages SDK pur, testable sur fixtures, et une machine d'états des outils.
   - Fin du parsing quadratique.
5. **`generate()` one-shot.** Les quatre copies (titre, rephrase, draft, commit) passent par `EngineDriver.generate`. Table `generation_usage(kind)`, ce qui corrige l'attribution d'usage.
6. **Capacités, modèles et options génériques.** `EngineCapabilities` dans le snapshot, `effortLevels` par modèle, et `mode` à la place de `planMode` (avec alias). Le daemon valide les options contre les capacités. Le renderer lit les capacités par accesseurs.
7. **Base et comptes génériques** (migration `user_version` 5).
   - Suppression du `CHECK`, ajout de `engine`, `engine_config` et `resume_token`.
   - `AgentAccountManager` délègue `authStatus`, `models`, `usage` et `login` au driver.
   - Cache de détection.
8. **Découpage de `ConversationManager`** en `RunService`, `ApprovalBroker`, `PromptAssembler`, `DelegationService` et `AttachmentService`. Ce n'est que du déplacement de code, avec des tests unitaires par service. On y ajoute la règle « chemins protégés appliqués même en auto ».
9. **Adapter Codex** : rebaser la PR #71 sur l'interface. Son transport JSON-RPC devient `engines/codex/`, et on supprime ses `if harness === "codex"`.
10. **Adapter ACP générique**, avec les presets **OMP** (`omp acp`) et **`opencode-acp`** (repli). Les tests utilisent un faux agent ACP scriptable.
11. **Adapter OpenCode natif** (`opencode serve`, client `@opencode/client/effect`, serveur partagé par environnement et par compte, healthcheck et redémarrage, détection de version d'API, fixtures par version) (§5.10).
12. **Adapter Pi (RPC natif)**, avec `approvals.enforcement = "none"` et seulement le mode auto dans l'UI (§5.11).
13. **Agents ACP custom** configurables par l'utilisateur (Gemini, Copilot, Cursor, Goose…).

Ordre et dépendances :

- Les étapes 1 à 4 sont séquentielles.
- 5, 6 et 8 peuvent avancer en parallèle après la 4.
- La 7 précède la 9.
- Les 10, 11 et 12 sont indépendantes une fois la 7 faite. La 11 dépend aussi du mode `shared-server` d'`EngineProcess` (étape 4).
- Côté RFC 0001, l'étape « `hello` handshake » peut embarquer `capabilities.engines` dès que l'étape 6 est livrée.

#### Étape Effect 4 : pourquoi en 2ᵉ position

**Décision : juste après l'extraction de l'adapter Claude, avant tout nouveau code Effect.**

- **Pas en 1ʳᵉ position.** L'étape 1 est petite (un wrapper autour de `runClaude`), donc la porter en Effect 4 ne coûte presque rien. Surtout, elle produit le **test golden des `ConversationEvent`**, qui est le meilleur filet de non-régression pour une migration de bibliothèque. Migrer d'abord reviendrait à migrer sans ce filet, sur le code le plus emmêlé.
- **Pas plus tard.** Les étapes 3 à 12 écrivent beaucoup de code Effect neuf : projector, `EngineProcess`, drivers Codex, ACP, OpenCode et Pi. Les écrire en Effect 3 voudrait dire les réécrire ensuite. L'adapter OpenCode natif (étape 11) exige de toute façon Effect 4 pour le client officiel.

**Périmètre**

- `apps/daemon` (32 fichiers importent `effect`), `apps/desktop` (18 fichiers : main, renderer et tests e2e), `packages/domain`, `packages/protocol` et `packages/database`.
- Dépendances (vérifié sur npm et dans le guide officiel `MIGRATION.md` d'Effect-TS/effect, oct. 2026, mis en œuvre dans #134) :
  - `effect` est épinglé exactement en **4.0.5**.
  - `@effect/sql`, `@effect/platform` et `@effect/experimental` n'ont **pas** de version 4. Leurs modules sont intégrés à `effect`, sous `effect/sql`, `effect/persistence`, `effect/reactivity`, et `FileSystem` et `Path` sont des modules de premier niveau.
  - **Il n'y a pas de chemins `effect/unstable/*` en 4.0.x final.** Ils ont existé pendant la bêta, puis ont été renommés en `effect/<module>`, sans alias de compatibilité. Le caractère instable est indiqué dans la doc (`@stability unstable`).
  - **SQLite : on garde `better-sqlite3`, pas `node:sqlite`.** `@effect/sql-sqlite-node` 4.0.5 (le seul driver Node en v4) est passé à `node:sqlite`. Or le desktop lance le daemon avec le `node` du système. `node:sqlite` exigerait donc un Node récent : non disponible sans flag avant 22.13, et `backup` vers 22.16. Il afficherait aussi un `ExperimentalWarning`, ouvrirait les transactions en `BEGIN IMMEDIATE` au lieu de `BEGIN`, et changerait la version de SQLite (3.51 contre 3.53). Chef a donc un petit client Effect 4 local sur better-sqlite3 (`packages/database/src/sqlite-client.ts`), construit sur l'API publique `effect/sql`, et `@effect/sql-sqlite-node` est retiré.
- Tout le monorepo bascule **en une fois**. Les schémas de `domain` et de `protocol` traversent daemon et desktop, et deux versions majeures d'Effect ne peuvent pas partager des `Schema` ni des `Context`.

**Changements attendus** (observés dans le code Effect 4 de T3 Code et d'OpenCode, liste à compléter avec le guide de migration officiel) :

- `Schema.Literal("a", "b")` devient `Schema.Literals(["a", "b"])`, et `Schema.Union(a, b)` devient `Schema.Union([a, b])`. C'est massif : environ 145 lignes utilisant `Schema.Literal`, `Union`, `TaggedError`, `parseJson` ou `decodeUnknownSync` dans `protocol`, 83 dans `domain` et 43 dans `database`.
- Imports par sous-module (`effect/Schema`, `effect/Stream`…).
- `Context.Tag` devient `Context.Service`. Le module reste `Context` : `ServiceMap` était le nom pendant la bêta.
- `Either` devient `Result` : `Effect.either` → `Effect.result`, `decodeUnknownEither` → `decodeUnknownResult`. `Result` et `Option` ne sont plus des Effects.
- Combinateurs : `catchAll` → `catch`, `catchAllCause` → `catchCause`, `catchSome` → `catchFilter`, `fork` → `forkChild`, `forkDaemon` → `forkDetach`, `Stream.repeatEffectOption` → `Stream.fromEffectRepeat` (avec fin par `Cause.done()`). `andThen` n'accepte plus que des Effects.
- Schema : `parseJson` → `fromJsonString`, `filter` → `.check(is*)`, `ParseError` → `SchemaError`. `Record({ key, value })` devient `Record(key, value)`. `Schema.UUID` disparaît : on utilise `isGUID()` pour garder le contrôle de forme de la v3, car `isUUID()` vérifie en plus les bits de version. `TaggedError` existe toujours, et `Data.TaggedError` ne change pas.
- TypeScript ≥ 5.9 en `strict` est requis : c'est le cas du repo (5.9.3).

**Risques**

1. **Compatibilité des données persistées.** `conversation_events.event`, `layout_json` et les snapshots sont du JSON encodé et décodé par `Schema`. Un changement d'encodage, même subtil (champs optionnels, `NullOr`, dates), rendrait l'historique illisible.
2. **SQLite** : changement de surface de la couche SQL (`effect/sql`) et changement de driver du paquet officiel (`node:sqlite`). On l'évite avec le client better-sqlite3 local, voir ci-dessus.
3. **Bundle** : `bun build` du daemon et externals, plus le renderer Electron.
4. **Version de TypeScript** minimale requise.
5. **PR #70 et #71** à rebaser sur Effect 4.

**Garder la PR relisible**

- **Aucun changement de comportement et aucun refactor mêlé.** Tout ce qui « pourrait être mieux » est noté pour une étape suivante.
- **Commits séparés par nature** :
  1. bump des versions (épinglées exactement, par exemple `effect@4.0.x`, alignées sur T3 Code et OpenCode) ;
  2. codemod ou remplacements mécaniques (`Literal` → `Literals`, `Union([...])`, imports), un commit par paquet, dans l'ordre `domain` → `protocol` → `database` → `daemon` → `desktop` ;
  3. corrections manuelles, petites et commentées ;
  4. ajustements de tests.

  Le relecteur peut ainsi survoler les commits mécaniques et lire en détail les commits manuels.

- **Filets** :
  - le test golden de l'étape 1 ;
  - un **test aller-retour de décodage** sur une copie anonymisée d'une vraie `chef.sqlite` : tous les events décodés en v3 puis en v4 doivent donner la même valeur et le même ré-encodage ;
  - la suite daemon, les e2e desktop et la CI lint/typecheck.
- **Plan B** : si la PR dépasse un volume relisible (au-delà d'environ 1 500 lignes non mécaniques), on la découpe en « bump + shims de compatibilité locaux », puis en retrait des shims, paquet par paquet. Ça reste une seule montée de version à la fois dans le dépôt.

---

## 8. Stratégie de test

- **Contrat d'adapter** : une seule suite `engineContract(driver, fixtures)` à faire passer à chaque driver. Elle couvre :
  - texte streamé, puis `turn.completed` ;
  - un outil `pending`, puis `running`, puis `completed` ;
  - une approbation qu'on refuse, puis une qu'on autorise ;
  - une interruption en plein tour, qui doit libérer le process (vérifié via `EngineProcess`) ;
  - une reprise par `ResumeToken` ;
  - un crash du process, qui donne `EngineCrashed` avec la fin de stderr ;
  - une option non supportée, qui donne une erreur typée.
- **Fixtures enregistrées** : transcripts natifs en NDJSON (SDK Claude, JSON-RPC Codex, ACP, JSONL Pi), rejoués par de faux binaires. On étend `tests/fixtures/controlled-claude.mjs` et `controlled-codex.mjs` (PR #71), sur le modèle du `ProviderReplayHarness` de T3.
- **Tests du mapper** (purs) : message natif → `EngineEvent`, en table-driven, sans process.
- **`FakeEngine` scriptable** (`engines/fake`) pour tester `RunService`, `ApprovalBroker` et le projector sans moteur réel, y compris pour l'e2e desktop.
- **Faux agent ACP** : un petit serveur ACP en TS dans `tests/fixtures`, pour l'adapter générique, sur le modèle de `FakeAcpAgentServer` de Zed.
- **Temps** : `TestClock` d'Effect pour les timeouts (reaper, login 10 min, coalescing).
- **Smoke tests réels** opt-in (`CHEF_LIVE_ENGINES=claude,codex,…`), jamais en CI et jamais avec les credentials du propriétaire. Ils servent à vérifier les « (à vérifier) » de ce document.
- **Non-régression étape 1** : snapshot des `ConversationEvent` produits par les fixtures Claude avant et après extraction. Ils doivent être identiques. Le même snapshot protège la migration Effect 4 (étape 2), avec le test aller-retour de décodage de la base.
- **OpenCode natif** : fixtures HTTP et SSE **par version d'API supportée**, et tests de redémarrage du serveur partagé (kill du process en plein tour, flux SSE silencieux, réconciliation des sessions). Le preset `opencode-acp` passe la même suite de contrat.
- **Pi** : test explicite que `approvalMode: "ask"` et `mode: "plan"` sont refusés avec une erreur typée, et que les `extension_ui_request` sont annulés.

---

## 9. Questions ouvertes

1. **Effect 3 ou 4 ?** **Tranchée : Effect 4.** Le monorepo migre à l'étape 2, juste après l'extraction de l'adapter Claude (justification au §7, « Étape Effect 4 »).
2. **ACP v1 ou v2 ?** **Caduque (révision du 3 nov. 2026)** : plus aucun moteur ne passe par ACP.
3. **OpenCode : ACP ou natif ?** **Caduque (révision du 3 nov. 2026)** : OpenCode est retiré.
4. **Pi sans approbations** : **révisée le 3 nov. 2026** : Pi embarqué reçoit les approbations de Chef via une extension inline `tool_call` ; `ask` est le mode par défaut et le mode plan est retiré.
5. **Pi ou OMP ?** **Révisée le 3 nov. 2026** : Pi seul, embarqué via son SDK. OMP est retiré.
6. **Skills et instructions** : **tranchée** : les skills sont gérés par Chef dans `<data>/skills` et chargés par Pi. Les `AGENTS.md`/`CLAUDE.md` du projet restent lus par Pi comme simple texte.
7. **Délégation (`delegate`)** : **tranchée** : via un outil custom Pi `delegate`. Capacité `tools.delegation`.
8. **Coût** : **tranchée** : c'est Pi qui le calcule, avec les prix par modèle de son catalogue ou de `models.json`.
9. **Profils multi-comptes** : **caduque** : un seul compte Pi, qui regroupe plusieurs fournisseurs.
10. **Licence** : **caduque** : plus d'adapter Claude.
