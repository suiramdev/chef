# Architecture et propriété du code

À lire avant de créer un module, déplacer une interface ou changer les imports. La [spec Chef](https://github.com/Romariin/chef-new/issues/1) décrit les parcours cibles et leur ordre ; les sources et configurations implémentées font foi pour les commandes et les chemins effectifs.

## Tracer un changement

1. Identifier le parcours observable et son propriétaire : renderer, preload/main Electron, daemon, ou contrat partagé. Lire son interface avant de créer une abstraction.
2. Garder les capacités système et l'état durable dans le daemon ; composer l'interface dans le renderer. Mettre à jour tous les consommateurs d'un contrat puis retirer l'ancien chemin.
3. Vérifier le parcours réel avec [Testing](testing.md) ; utiliser les scripts du dépôt.

## Arborescence des workspaces

La racine du dépôt contient les manifests et configurations du monorepo (`package.json`, `bun.lock`, `turbo.json`, `tsconfig.json`, `oxlint.config.mjs`, `oxfmt.config.mjs`), les guides et éventuellement des scripts dans `tooling/` : **aucun fichier `.ts` à la racine**, d'où les configurations Oxlint/Oxfmt en `.mjs`, passées explicitement par `-c`. Tout code TypeScript applicatif vit sous le `src/` de son app ou package ; les tests restent auprès du workspace qu'ils exercent. Un fichier de configuration propre à un outil appartient au workspace concerné, pas à la racine du dépôt, sauf s'il couvre tout le monorepo.

```text
apps/
  desktop/
    src/
      main/          # fenêtre, démarrage et connexion au daemon
      preload/       # pont contextBridge limité
      renderer/      # racine FSD React
    tests/            # parcours desktop de bout en bout
  daemon/
    src/             # bootstrap Effect, Git, PTY, Runs, adaptateurs locaux
  e2e/
    src/             # fournisseur Electron, relais CDP, juge Jev, serveur du renderer
    tests/           # suite e2e agentique sur le desktop packagé
packages/
  domain/
    src/             # concepts et schémas partagés, sans I/O
  protocol/
    src/             # commandes et événements typés, sans transport concret
  database/
    src/             # SQLite, migrations et requêtes Node uniquement
  ui/
    src/             # primitives shadcn/Base UI, styles et stories
    .storybook/      # consommateur React/Vite et configuration du catalogue
```

Chaque workspace possède son manifest et sa configuration TypeScript. Créer ses répertoires fonctionnels sous `src/` au fil des parcours, pas un squelette vide pour chaque concept. Les commandes d'outil sont définies par le workspace propriétaire et composées par les scripts du monorepo.

## Frontières d'exécution

- Le **renderer** React affiche l'état et envoie des intentions. Il ne lit pas directement le système de fichiers et ne lance ni Git, ni PTY, ni agents.
- Le **preload** expose une API minimale via `contextBridge` ; le **main** Electron gère la fenêtre et l'accès au daemon, pas la logique métier. Les commandes privées traversent ce pont sous forme de JSON sérialisé dans le renderer, puis sont décodées avec le schéma public `Command` dans le main avant l’enveloppe daemon inchangée. Cette représentation préserve les clés opaques des réponses natives sans passer par la copie d’objets du pont. Garder isolation de contexte et sandbox du renderer.
- Le **daemon** Node est propriétaire des Projects, Threads, Sessions durables, Runs, processus et événements. Le protocole typé définit les commandes, résultats et événements entre UI et daemon ; décoder les messages à chaque frontière.
- `apps/desktop` possède main, preload et renderer. Le renderer n'importe que des contrats compatibles navigateur ; le main/preload ne portent pas les règles des Projects, Threads ou Runs. `apps/daemon` est l'exécutable Node et garde ses intégrations Git, PTY et agents tant qu'un autre consommateur n'exige pas leur extraction. `apps/e2e` fait exception à la règle des tests auprès de leur workspace : il isole les dépendances e2e et modèles du desktop, n'importe aucun workspace et ne lit du desktop que ses sorties de build (`out/`, `dist/renderer`).
- `packages/domain` porte les invariants et schémas partagés sans React, Electron, SQL ni I/O. `packages/protocol` dépend du domaine et décrit les messages, pas le WebSocket lui-même. `packages/database` dépend du domaine, encapsule SQLite/migrations, et n'est accessible qu'au daemon ou à ses outils de migration. Les packages n'importent aucun `apps/*`.
- Le desktop dépend des interfaces publiques du domaine/protocole ; le daemon dépend du domaine, protocole et database. Importer les packages par leurs `exports` déclarés, jamais par un chemin relatif entre workspaces, un alias vers leur `src/` ou un import profond non exporté. Éviter les cycles et les ré-exports de compatibilité.
- `packages/ui` possède les primitives shadcn/Base UI et leur thème Tailwind v4 ; Storybook en est le premier consommateur réel, conformément à la [spec UI](https://github.com/Romariin/chef-new/issues/18). Le renderer consomme ses exports publics sans recopier les primitives ni ajouter une façade de ré-export. Le package UI ne dépend ni d'une app ni d'un runtime serveur et n'est pas une racine FSD. Les éventuels packages Git/agents/forges attendent une interface réelle ; voir [Technologies](technology.md).

L’intégration conversation reste dans le daemon : `conversations.ts` possède réservation, single-flight, contexte Project, plan AI, acquisition des workspaces, approvals et reprise durable ; `agents.ts` définit l’interface d’exécution neutre (sortie structurée, flux, autorisations, délégation supervisée et environnement préparé) et distribue uniquement vers les adaptateurs implémentés. `claude.ts` possède le SDK Claude officiel, la traduction des décisions/questions natives et le serveur MCP de délégation ; `codex.ts` possède le transport JSONL du véritable `codex app-server`, ses gardes de confiance, approbations et sessions, sans exposer ces formats à l’orchestrateur. La délégation Chef reste une capacité Claude, sans faux outil Codex. `AgentAccountManager` résout les comptes du registre SQLite et capture un environnement natif par requête : les sélecteurs absents, vides ou présents du profil par défaut restent inchangés. Il possède les sondes de statut séparées et les commandes natives de connexion affichées, sans lire de fichiers de credentials ni lancer de connexion. `harnesses.ts` découvre uniquement les exécutables réels et leurs versions ; Tools conserve son inventaire d’installation. `processes.ts` partage les gardes d’identité et l’arrêt des descendants entre agents et terminaux. Le renderer ne connaît ni format natif Claude/Codex, ni chemin fourni par le modèle, ni secret. Cette interface reste interne au daemon, sans package agents ni adaptateur fictif.

Le manager possède aussi la création, le renommage et le retrait des profils Claude additionnels : le daemon prépare exclusivement leurs répertoires natifs, fournit le même environnement isolé à la sonde et au Run, puis revérifie leur connexion d’abonnement avant toute réservation. SQLite arbitre les noms et interdit le retrait d’un compte par défaut ou référencé par un Thread, même terminé ; retirer une entrée du registre ne supprime jamais ses fichiers natifs. Settings envoie ces intentions via le protocole et le cache d’environnement existants, sans lire les credentials ni implémenter un flux OAuth.

## Feature-Sliced Design : uniquement dans le renderer

À l'amorçage, placer une racine FSD dans `apps/desktop/src/renderer`. Le daemon, le preload, le main et les packages métier ne sont **pas** des racines FSD.

```text
app → pages → widgets → features → entities → shared
```

Un slice peut importer les couches inférieures, jamais un autre slice de sa propre couche. Composer leurs interactions plus haut. `app` et `shared` ont des segments plutôt que des slices métier. Ne créer que les couches et segments nécessaires :

- `app` : amorçage React, providers, connexion au daemon, router TanStack et adaptation des routes, styles globaux et sélection des écrans.
- `pages` : écrans Projet et Thread, chargement/états vides/erreurs et interactions propres à l'écran. Les pages n'importent pas les définitions de routes de `app` ; le parcours initial peut rester ici tant qu'il n'existe pas de réutilisation.
- `widgets` : blocs d'écran autonomes et volumineux, réutilisés ou indépendants au sein d'un écran, par exemple une zone de panneaux si elle sert plusieurs vues.
- `features` : actions utilisateur réutilisées, comme créer un Thread ou lancer un Run **si** plusieurs écrans les partagent. La seule existence d'une action ne justifie pas une feature.
- `entities` : représentation réutilisable des concepts Project, Thread, Session ou Run ; leurs contrats durables restent dans le domaine partagé, pas dans des types dupliqués côté UI.
- `shared` : client du protocole et bibliothèques ciblées propres au renderer. Les primitives génériques viennent de `@chef/ui` ; les compositions métier restent dans leur page, widget ou feature.

Segments selon leur rôle : `ui` (présentation), `model` (état et invariants locaux), `api` (adaptation au protocole), `lib` (bibliothèque interne ciblée), `config` (configuration). Éviter les répertoires fourre-tout `components`, `hooks` ou `utils` au sommet.

Les autres slices consomment l'interface publique explicite du slice (`index.ts`, exports nommés). À l'intérieur d'un slice, importer ses propres fichiers relativement, jamais via son index. Garder les imports serveur/Node hors des interfaces du renderer. Si un contrat traverse plusieurs runtimes, l'exposer depuis son package propriétaire ; ne pas créer de ré-export de compatibilité dans une couche UI.

Lors du bootstrap du renderer, ajouter Steiger et son plugin FSD pour contrôler les imports entre slices ; compléter ce contrôle par une règle d'import entre workspaces qui interdit notamment renderer → database/daemon et packages → apps. Les règles officielles des [couches](https://feature-sliced.design/docs/reference/layers) et des [interfaces publiques](https://feature-sliced.design/docs/reference/public-api) font référence.
