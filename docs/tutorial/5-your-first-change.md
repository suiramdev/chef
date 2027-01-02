# 5. Your first change

You know the parts. Now run them from source and follow one small feature through all of them.

## Run Chef from source

You need [Bun](https://bun.sh) 1.4.4, Node.js 22.19 or later, and `git`.

```bash
git clone https://github.com/suiramdev/chef.git
cd chef
bun install
bun run start
```

This builds the daemon, then opens the app. Its data goes in `.chef-dev/`, apart from an installed Chef.

After you change the daemon, run `bun run start` again: Chef sees that the running daemon is older than the build and replaces it.

## Read one feature from end to end

Renaming a mission is a good one: it is small, and it crosses every part.

```mermaid
flowchart LR
  A["1. Dialog"] --> B["2. Command"] --> C["3. Permission"] --> D["4. Handler"] --> E["5. Database"] --> F["6. Snapshot"]
  F -.->|"new name everywhere"| A
```

**1. The dialog** sends a command. `apps/desktop/src/renderer/widgets/mission-actions/ui/RenameMissionDialog.tsx`:

```tsx
await desktop.request({ type: "rename-mission", missionId: mission.id, name });
```

**2. The command** has a schema. `packages/protocol/src/index.ts`:

```ts
Schema.Struct({
  type: Schema.Literal("rename-mission"),
  missionId: MissionId,
  name: Mission.fields.name,
}),
```

**3. The permission** is in the same file, in `commandScopes`. TypeScript fails if a command has none:

```ts
"rename-mission": "operate",
```

**4. The handler** does the work. `apps/daemon/src/server/handlers/missions.ts`:

```ts
Match.when({ type: "rename-mission" }, ({ missionId, name }) =>
  attempt(() => store.renameMission(missionId, name)),
),
```

`Match.exhaustive`, a few lines below, makes TypeScript fail if a command isn't handled.

**5. The database** runs the SQL: `renameMission` in `packages/database/src/index.ts`.

**6. The snapshot.** The handler returns `changed`. That tells `server/request.ts` to read a new snapshot, reply with it, and push it to every client. The sidebar, the tab and the phone all show the new name, and the dialog didn't have to update any of them.

To add a command of your own, go through the same six places in the same order. TypeScript points at most of the ones you forget.

## Where do I look?

| To change                        | Start in                                                                 |
| -------------------------------- | ------------------------------------------------------------------------ |
| The mission screen               | `apps/desktop/src/renderer/pages/mission`                                |
| How messages and steps are drawn | `apps/desktop/src/renderer/widgets/chat-transcript`                      |
| A button, dialog or color        | `packages/ui`                                                            |
| How missions start, run and stop | `apps/daemon/src/threads`                                                |
| What needs an approval           | `apps/daemon/src/threads/approvals`                                      |
| Worktrees and branches           | `apps/daemon/src/missions`                                               |
| Pull requests and forges         | `apps/daemon/src/forge`                                                  |
| Models and the agent's tools     | `apps/daemon/src/engines/adapter`                                        |
| What is stored                   | `packages/database`                                                      |
| The phone app                    | `apps/mobile`                                                            |
| Marketplace agents and skills    | The [chef-catalog](https://github.com/suiramdev/chef-catalog) repository |

## Check your change

```bash
bun run lint          # import rules, layers, code style
bun run typecheck
bun run format        # fixes formatting
```

Then test what you changed. Most product tests drive the real packaged app and a real daemon, on temporary repositories. Only the model is scripted, as in this tutorial's screenshots:

```bash
bun run package:desktop
cd apps/desktop
bunx playwright test --config playwright.config.ts approval-mode
```

The last word picks the test files to run, here `apps/desktop/tests/approval-mode.e2e.ts`.

## Send it

Open a pull request to the `dev` branch and fill in the template. Before that, read:

- the [contributing guide](../../.github/CONTRIBUTING.md), to find and claim an issue
- [Architecture](../agents/architecture.md), [Technologies](../agents/technology.md), [UI](../agents/ui.md) and [Testing](../agents/testing.md), the rules the checks enforce

That's the whole tour. A good first exercise: run a mission of your own, then find each of its steps in the code with the table above.
