# 2. The parts

You have seen what Chef does. This step shows which programs do it, and where their code is.

## Four pieces, one chain

A click goes through four pieces. Each one only knows its neighbours.

```mermaid
flowchart LR
  subgraph Desktop["Desktop app (Electron)"]
    R["Renderer<br/>React interface"]
    P["Preload<br/>window.chef"]
    M["Main<br/>windows, connection"]
    R <--> P
    P <-->|Electron IPC| M
  end
  subgraph Local["Daemon (Node.js)"]
    D["Commands, missions,<br/>Git, terminals, agents"]
    S[("SQLite")]
    D <--> S
  end
  M <-->|"WebSocket over<br/>a local socket"| D
```

| Piece        | Its job                                                            | It must not                           | Code                        |
| ------------ | ------------------------------------------------------------------ | ------------------------------------- | --------------------------- |
| **Renderer** | Draws the interface and sends what you asked for                   | Touch files, Git, terminals or agents | `apps/desktop/src/renderer` |
| **Preload**  | Gives the renderer a short list of allowed calls: `window.chef`    | Hold logic                            | `apps/desktop/src/preload`  |
| **Main**     | Opens windows, starts the daemon, keeps the connection             | Hold business logic                   | `apps/desktop/src/main`     |
| **Daemon**   | Owns the projects, missions, processes and data, and does the work | Know how things are drawn             | `apps/daemon/src`           |

This split explains three things you can observe:

- **The work survives the window**, because the daemon is a separate process.
- **A server can run your agents**, because the daemon works without the desktop app.
- **The phone app can do nearly the same things**, because it sends the same commands to the same daemon.

### What happens when you open Chef

Main tries to connect to a daemon. If none answers, it starts one and tries again for up to 8 seconds. The two then say hello and compare their protocol versions. If those don't match, Chef tells you instead of guessing. See `ensureConnected` in `apps/desktop/src/main/index.ts`.

## How they talk

There are two kinds of message.

**A command gets a reply.** The window asks, the daemon answers. The `id` ties them together:

```json
{ "id": "7c1f…", "command": { "type": "rename-mission", "missionId": "dc82…", "name": "Servings" } }
```

**A push arrives by itself.** The daemon tells every connected client that something changed:

| Push               | It carries                                              | Used for                              |
| ------------------ | ------------------------------------------------------- | ------------------------------------- |
| `snapshot-changed` | The current state: projects, missions, agents, activity | The sidebar, titles, status dots      |
| `thread-event`     | One new event of one conversation                       | The messages and steps as they appear |
| `terminal-event`   | Output of one terminal                                  | The terminal                          |

Why two for missions? The snapshot leaves conversations out, so it can be sent whole, which makes it hard to get wrong. A conversation can be very long, so only its new events travel.

Every message has a schema in `packages/protocol`, written with [Effect Schema](https://effect.website/docs/schema/introduction/). It gives both the TypeScript type and the check at run time. A message that doesn't match is refused at the door, not halfway through the work.

## Where the code lives

Chef is a monorepo: several packages in one repository.

```text
apps/
  desktop/    the desktop app: main, preload, renderer
  daemon/     the daemon
  mobile/     the phone app (Expo)
  website/    the website
  docs/       the documentation site, for people who use Chef
  e2e/        tests where an agent drives the app
packages/
  domain/     what a mission, a project, an event is
  protocol/   the commands and pushes above
  database/   SQLite and its migrations, for the daemon only
  ui/         buttons, dialogs and other shared components
  client-runtime/   logic shared by the desktop and phone apps
  avatars/    the agents' avatars
  plugin-sdk/, plugin-analytics/   see step 4
```

Arrows mean "imports" (main ones only):

```mermaid
flowchart TB
  desktop --> client-runtime
  mobile --> client-runtime
  desktop --> ui
  desktop --> protocol
  daemon --> protocol
  daemon --> database
  client-runtime --> protocol
  protocol --> domain
  database --> domain
```

The desktop app and the daemon never import each other. They only share `protocol` and `domain`. `bun run lint` fails if someone breaks this.

The renderer has its own layers. Each one may only import from those on its right:

```text
app → pages → widgets → features → entities → shared
```

For example, `pages/mission` is the mission screen, `widgets/chat-transcript` draws the conversation inside it, and `features/archive-mission` is one action used in several screens.

## Where your data lives

The daemon keeps everything in one data folder, called `<data>` in this tutorial:

```text
<data>/
  chef.sqlite       projects, missions, conversations, settings, sealed credentials
  worktrees/        one folder per mission that has its own worktree
  attachments/      files you added to messages
  agents/           one folder per account you added to a coding CLI, and the models Chef found
  daemon.sock       the local socket (Windows uses a named pipe)
  daemon.lock       the process id of the running daemon
```

Run from source, `<data>` is `.chef-dev/` in the repository. The data stays on this machine, but an agent sends what it works on to the model you chose.

## Check yourself

1. The renderer needs the list of branches of a repository. May it run `git branch`?
2. Which package would you open to learn which fields a mission has?

<details>
<summary>Answers</summary>

1. No. It sends the `repository-branches` command, and the daemon runs Git.
2. `packages/domain`.

</details>

Next: [3. Inside a mission](3-inside-a-mission.md)
