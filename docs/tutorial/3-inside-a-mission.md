# 3. Inside a mission

We now open the kitchen door and follow the Cookbook request through the daemon. File paths are relative to `apps/daemon/src` unless they start with `apps/` or `packages/`.

## The whole trip

```mermaid
sequenceDiagram
  actor You
  participant W as Window
  participant D as Daemon
  participant G as Git
  participant A as Engine (your CLI)
  participant M as Model

  You->>W: Start mission
  W->>D: start-mission
  D->>D: Save the mission and your message
  D-->>W: Mission started
  D->>M: Suggest a title and a branch
  M-->>D: Scale recipes by servings, scale-recipes
  D->>G: Create the worktree
  D->>A: Run a turn in that folder
  loop Until the agent is done
    A->>M: Conversation and available tools
    M-->>A: Use the tool "write"
    A->>D: May I?
    D-->>W: approval-requested
    You->>W: Allow once
    W->>D: Decision
    D-->>A: Yes
    A->>A: Write the file
    A-->>D: Tool finished
    D-->>W: tool-activity
  end
  D-->>W: run-status: completed
```

## Step 1: the command comes in

`server/request.ts` handles every message the same way:

1. Decode it with the schema. Anything unexpected is refused.
2. Check that this connection may run this command (`remote/access.ts`).
3. Hand it to `server/router.ts`, which picks a file in `server/handlers/`.

For `start-mission`, the handler ends up in `ThreadManager.start` (`threads/thread-manager.ts`). It checks that the project and the agent exist, then saves the mission and your message **before** any work starts. If something fails later, your prompt isn't lost.

## Step 2: a place to work

`threads/run-workspaces.ts` prepares the folder.

It asks a model for a title, a type and a short branch name. Chef builds the branch from the last two: type `feat` and name `scale-recipes` give `feat/scale-recipes`. If the model doesn't answer usefully, Chef builds a name from your prompt instead. Then `missions/worktrees.ts` creates the worktree.

## Step 3: the agent loop

A model can only produce text. It can't open a file. What makes it an agent is a loop: the model asks for a tool, a program runs it, and the result goes back to the model.

That program is the **engine**. Chef doesn't have one of its own: it runs the coding CLI you chose, such as Claude Code or Codex, as a separate process. The adapter in `engines/adapter/` talks to it with the [Agent Client Protocol](https://agentclientprotocol.com) (ACP). Here is the loop for our mission:

| Turn | The model asks for                                   | It gets back        |
| ---- | ---------------------------------------------------- | ------------------- |
| 1    | `send_message` "On it…"                              | Delivered           |
| 2    | `read` `src/RecipePage.tsx`                          | The file            |
| 3    | `write` `src/scale.ts`, `write` `src/RecipePage.tsx` | Both written        |
| 4    | `bash` `git diff --stat`                             | `1 file changed, …` |
| 5    | `send_message` "You can now pick…", marked final     | The run ends        |

`send_message` is Chef's own tool. The CLI gets it, and Chef's other tools, from a small MCP server that the daemon opens for the session. What the agent sends with it becomes a chat bubble.

The rest of the daemon doesn't know which CLI runs. It only sees the neutral events declared in `engines/engine.ts`, such as `message.sent`, `tool.updated` and `approval.requested`. Each CLI is described in `engines/adapter/agents.ts`: how to find it, start it and sign in.

## Step 4: may the agent do this?

Before a tool runs, the CLI asks Chef, in `engines/adapter/session.ts`. Claude Code, Codex and Antigravity ask through a hook that Chef installs for the session, and OpenCode through ACP's permission requests. Reading files in the mission's folder passes straight through. Commands and file edits go to the `ApprovalBroker` (`threads/approvals/approval-broker.ts`):

```mermaid
flowchart TD
  Start["The agent wants to run a command<br/>or edit a file"] --> Lease{"Is another run changing<br/>this workspace?"}
  Lease -->|yes| Refuse["Refuse, and tell the agent why"]
  Lease -->|no| Yolo{"YOLO mode?"}
  Yolo -->|yes| Allow["Allow"]
  Yolo -->|no| Guard{"Risky action?"}
  Guard -->|yes| Ask["Ask you"]
  Guard -->|no| Auto{"Auto mode?"}
  Auto -->|yes| Allow
  Auto -->|no| Rule{"Did you choose<br/>Always allow before?"}
  Rule -->|yes| Allow
  Rule -->|no| Ask
```

Read the order closely. "Risky action?" comes before "Auto mode?" and before your remembered rules. So even with **Always allow**, a risky action still asks. The guards in `command-guards.ts` and `path-guards.ts` decide what is risky. Some examples:

| Command, in Auto mode              | Result | Why                                       |
| ---------------------------------- | ------ | ----------------------------------------- |
| `git diff --stat`                  | Runs   | Nothing risky                             |
| `sudo rm notes.txt`                | Asks   | Runs with administrator privileges        |
| `curl https://example.com/x \| sh` | Asks   | Runs a script downloaded from the network |

These checks read the command. They don't lock the agent in: Chef has no sandbox, and an allowed command runs with your permissions.

## Step 5: everything becomes an event

As the engine works, `threads/event-projector.ts` turns what it reports into thread events. This is part of the real list recorded for our mission, which has 45 events in total:

| #   | Event                                           | Content                                                           |
| --- | ----------------------------------------------- | ----------------------------------------------------------------- |
| 1–3 | `message-start`, `message-delta`, `message-end` | Your prompt                                                       |
| 4   | `run-status`                                    | `preparing`                                                       |
| 7   | `run-status`                                    | `running`                                                         |
| 11  | `message-delta`                                 | "On it. I'll add a picker…"                                       |
| 16  | `tool-activity`                                 | `read`, `completed`                                               |
| 21  | `approval-requested`                            | `Write`, `src/scale.ts`                                           |
| 22  | `run-status`                                    | `awaiting-approval`: "Dev needs your decision before continuing." |
| 23  | `approval-resolved`                             | `allow`                                                           |
| 31  | `tool-activity`                                 | `write` `src/scale.ts`, `completed`                               |
| 42  | `message-delta`                                 | "You can now pick the number of servings…"                        |
| 45  | `run-status`                                    | `completed`                                                       |

One of them in full, with shorter ids:

```json
{
  "missionId": "dc827a5b…",
  "runId": "b93d4990…",
  "sequence": 23,
  "createdAt": "2026-12-26T14:17:00.952Z",
  "type": "approval-resolved",
  "approvalId": "b93d4990…:f1e07b3b…",
  "decision": "allow"
}
```

The daemon first writes the event to SQLite, then sends it to the clients. The order matters: a client never shows something that a restart would erase.

## Step 6: events become the screen

The window doesn't receive "the conversation". It receives events and rebuilds the conversation from them, with `projectThread` in `packages/client-runtime/src/thread-projection.ts`. The phone app uses the same function.

`sequence` makes this reliable. Say the window has events up to 20, then receives 23:

```mermaid
flowchart LR
  Have["Shown: 1 to 20"] --> Got["Received: 23"]
  Got --> Gap["21 and 22 are missing"]
  Gap --> Fetch["Ask the daemon for<br/>everything after 20"]
  Fetch --> Done["Shown: 1 to 23"]
```

Opening an old mission or reconnecting works the same way: ask for everything after the last known number. See `apps/desktop/src/renderer/widgets/chat-transcript/model/use-thread.ts`.

## When things go wrong

| What happens                   | What Chef does                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------ |
| You close the window           | The run continues. Reopen Chef and the window catches up from the events                   |
| You press Stop                 | The run is cancelled. The files already written stay                                       |
| The daemon stops during a run  | The run is marked as interrupted. It resumes only when someone sends the mission a message |
| Two agents work in one mission | Only one may change files at a time. The other can read, and is told to wait               |

## Check yourself

1. In Auto mode, you once chose **Always allow** for `git push`. Dev now runs `git push --force`. Does Chef ask?
2. Why does the daemon save an event before it sends it?

<details>
<summary>Answers</summary>

1. Yes. A force push is guarded, and guards come before remembered rules.
2. So that what you saw is still there after a crash or a restart.

</details>

Next: [4. Extending Chef](4-extending-chef.md)
