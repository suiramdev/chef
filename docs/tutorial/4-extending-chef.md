# 4. Extending Chef

Chef can grow in several ways. Most of them are in the **Marketplace**.

![The Marketplace, on the Agents page. The sidebar lists Agents, Skills, Connectors and Plug-ins, then your agents: Recruiter, Lead, Dev and Reviewer.](images/06-marketplace.png)

## Which one do I need?

```mermaid
flowchart TD
  Q{"What do you want<br/>to change?"}
  Q -->|"Who does the work"| Agent["Agent"]
  Q -->|"What agents know how to do"| Skill["Skill"]
  Q -->|"Which services agents can use"| Connector["Connector"]
  Q -->|"The tools or models<br/>agents have"| Ext["Pi extension"]
  Q -->|"Chef itself: pages, buttons,<br/>how the daemon acts"| Plugin["Chef plug-in"]
```

| Kind             | What it is                                                           | Example                                        | Needs code |
| ---------------- | -------------------------------------------------------------------- | ---------------------------------------------- | ---------- |
| **Agent**        | A name, a job, instructions, and optionally its own model and skills | Reviewer: "Reviews changes without editing"    | No         |
| **Skill**        | A folder with a `SKILL.md`, which an agent reads when a task matches | "How we write release notes"                   | No         |
| **Connector**    | A link to an outside service, through an MCP server                  | Let agents read your Notion pages              | No         |
| **Pi extension** | Code that gives agents tools, commands or models                     | `chef-claude-bridge`, which adds Claude models | Yes        |
| **Chef plug-in** | Code that adds to Chef's interface or daemon, or changes them        | The Analytics page                             | Yes        |

Pi extensions and Chef plug-ins are both under **Plug-ins** in the Marketplace.

## Agents working together

An agent can do more than answer you:

```mermaid
flowchart LR
  You([You]) --> Lead
  Lead -->|"starts a mission"| Dev
  Lead -->|"asks a question"| Reviewer
  Dev -->|"runs sub-agents"| Sub["Short-lived helpers"]
  Dev -->|"hands the mission over"| Reviewer
```

- **Start a mission** for another agent, which works in its own worktree.
- **Message** another agent, and use its answer.
- **Hand a mission over**, so that another agent owns it and answers in it.
- **Run sub-agents**: helpers with an empty memory that do one task and report back.

To create an agent, open **Marketplace > Agents > New agent**, or describe the job to Recruiter. Mention an agent with `@` in a mission to bring it in.

## A plug-in in two files

This plug-in adds a page that counts your missions. Create a folder with these two files.

`package.json`:

```json
{
  "name": "chef-hello",
  "version": "1.0.0",
  "type": "module",
  "chef": { "id": "hello", "name": "Hello", "sdk": "^0.1.7", "app": "dist/app.js" }
}
```

`dist/app.js`:

```js
import { definePlugin } from "@usechef/plugin-sdk/app";
import { createElement as h } from "react";

export default definePlugin((chef) => {
  chef.page({
    id: "hello",
    title: "Hello",
    sidebar: true,
    component() {
      const missions = chef.useMissions();

      return h("p", null, `You have ${missions.length} missions.`);
    },
  });
});
```

Open **Marketplace > Plug-ins > Add plug-in** and enter the folder's full path. **Hello** appears in the sidebar. `chef.useMissions()` reads the missions from the snapshot of step 2, so the count updates by itself.

You can also ask Chef: **Marketplace > Plug-ins > Create a plug-in** has an agent write one for you.

A plug-in can have two parts, one on each side of the connection from step 2:

```mermaid
flowchart LR
  subgraph Window
    App["Interface part<br/>pages, buttons, styles"]
  end
  subgraph Daemon
    Back["Daemon part<br/>behaviour, storage, secrets"]
  end
  App <-->|"call, events"| Back
```

A plug-in runs with your permissions, without a sandbox. Install only what you trust. If one breaks Chef, safe mode starts Chef without plug-ins.

The daemon part also applies to your phone. The interface part only shows in the desktop app.

The full guide is [Chef plug-ins](../plugins.md), and [chef-catalog](https://github.com/suiramdev/chef-catalog/tree/main/examples) has three whole examples: a mission board, house rules and a decision log. For extensions, see [Pi extensions in Chef](../extensions.md).

> The plug-in API is at version 0.1 and can change until 1.0.

## Other computers and your phone

The window can talk to more than the daemon on your computer:

```mermaid
flowchart LR
  Desktop["Chef on your computer"] --> Local["Its own daemon"]
  Desktop --> Server["Daemon on a server"]
  Phone["Chef on your phone"] --> Local
  Phone --> Server
```

The phone runs no agents. It connects straight to the daemons you pair it with, over a private network such as Tailscale, or an https address. Nothing goes through a Chef server in between.

A paired device gets permissions, called scopes: `read`, `operate`, `git`, `terminal` and `admin`. The daemon checks them on every command, as you saw in [the command comes in](3-inside-a-mission.md#step-1-the-command-comes-in).

- To pair a phone, see [On your phone](../../README.md#on-your-phone).
- To run the daemon on a server, see the [daemon guide](../../apps/daemon/README.md).

Next: [5. Your first change](5-your-first-change.md)
