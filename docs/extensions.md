# Pi extensions in Chef

Chef runs its agents on an embedded [Pi](https://pi.dev). A Pi extension, or a Pi package that ships extensions, loads in Chef's conversations. This page lists what an extension can rely on in Chef, and what Chef ignores. To change Chef's interface instead, write a [Chef plug-in](plugins.md). An extension can also work with one: see [Add a tool for agents](plugins.md#add-a-tool-for-agents).

## Installing

- **Marketplace › Plug-ins › Add plug-in** takes an npm source (`npm:name`, `npm:name@1.2.3`), the link of a package on npmjs.com, a Git or https URL, or a local folder. Each extension can be turned on or off there.
- Files and folders placed in `<data>/pi/agent/extensions` also load. Marketplace › Plug-ins › Installed shows the folder's path.
- Chef never reads `~/.pi`, a workspace `.pi` folder or Pi's `settings.json`.

## Where an extension runs

- In the daemon process, with your permissions. A blocking or crashing extension affects the daemon.
- In every full conversation, for every agent. Extensions are not scoped per agent.
- Never in restricted child runs (delegated runs with a named tool list) or in structured generations (titles, commit messages, rephrasing, drafts).
- Once more, outside any conversation, when Chef builds the model catalog. This load only collects the providers the extension registers; it never receives session events.

## Agent directory

`PI_CODING_AGENT_DIR` and `getAgentDir()` point to `<data>/pi/agent`, not `~/.pi/agent`. An extension's configuration and state files live there, for example `claude-bridge.json`. Chef has no UI for these files yet: edit them by hand. Marketplace › Plug-ins › Installed shows the folder's path.

## Supported APIs

| API                                                       | In Chef                                                                                                                                                                                      |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pi.registerTool`                                         | The model can call the tool in every conversation. Calls follow the thread's approval mode like any other tool.                                                                              |
| `pi.registerCommand`                                      | Runs when the user's message starts with `/name`.                                                                                                                                            |
| `pi.on(...)` events                                       | Delivered in conversations: `session_start`, `agent_start`, `tool_call`, `session_compact`, `session_shutdown` and the rest of Pi's session events.                                          |
| `pi.registerProvider`, `pi.registerNativeProvider`        | The provider's models appear in Chef's model picker under the Pi account, labelled with the provider's `name` (or its id). A thread can run on them. Turning the extension off removes them. |
| `ctx.ui.select`, `confirm`, `input`, `editor`             | Shown as questions in the thread.                                                                                                                                                            |
| `ctx.ui.notify`                                           | Shown as a note in the thread.                                                                                                                                                               |
| `ctx.newSession`, `fork`, `navigateTree`, `switchSession` | Report a cancellation: Chef owns the session lifecycle.                                                                                                                                      |
| `ctx.reload`                                              | Reloads resources and emits `session_start` again on the same session.                                                                                                                       |

Errors while loading an extension, or thrown from one of its event handlers, are shown in the thread. A provider whose stream ends with an error fails the turn, and the thread shows the provider's message.

## Ignored APIs

These keep Pi's headless behavior: they do nothing, or return `undefined`.

- `ctx.ui.setStatus`, `setWidget`, `setWorkingMessage`, `setFooter`, `setHeader`, `custom` and the editor hooks.
- `pi.registerToolRenderer`, `pi.registerMessageRenderer`: Chef renders tool calls and messages itself.
- Keyboard shortcuts and CLI flags registered by an extension.

## Credentials

Chef keeps model-provider credentials sealed in its own database, never in `auth.json`. An extension that reads a provider credential through Pi's model runtime (for example the optional `env` of a stored credential) reads it from Chef's store. Nothing is written to `auth.json` or `~/.pi`.

A provider that needs no key, such as one that drives a locally signed-in CLI, works without one.

## Example: the Claude bridge

1. Install `chef-claude-bridge` in Marketplace › Plug-ins. It comes from npm (`npm:chef-claude-bridge`), and its `claude-bridge/*` models appear in the model picker under Claude Code. Its source is in [`chef-catalog`](https://github.com/suiramdev/chef-catalog/tree/main/extensions/chef-claude-bridge).
2. The bridge drives the `claude` command with its own sign-in. If Claude Code isn't signed in, the thread fails with Claude Code's message, such as "Not logged in · Please run /login".
3. Optional settings go in `<data>/pi/agent/claude-bridge.json`.

## Example: the Antigravity bridge

1. Install `chef-antigravity-bridge` in Marketplace › Plug-ins, then sign in to **Antigravity CLI** in Settings › Models. Its source and limits are in [`chef-catalog`](https://github.com/suiramdev/chef-catalog/tree/main/extensions/chef-antigravity-bridge).
2. The bridge runs the unmodified `agy` command over the Agent Client Protocol (ACP). Antigravity's own agent does the work, and each of its tools goes through Chef's approvals.
3. It is separate from Chef's built-in **Antigravity** provider, which signs in to Google directly.
