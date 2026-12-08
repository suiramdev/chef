# Pi extensions in Chef

Chef runs its agents on an embedded [Pi](https://pi.dev). A Pi extension, or a Pi package that ships extensions, loads in Chef's conversations. This page lists what an extension can rely on in Chef, and what Chef ignores.

## Installing

- **Settings › Extensions › Install package** takes an npm source (`npm:name`, `npm:name@1.2.3`), a Git or https URL, or a local folder. Each extension can be turned on or off there.
- Files and folders placed in `<data>/pi/agent/extensions` also load. Settings › Extensions shows the folder's path.
- Chef never reads `~/.pi`, a workspace `.pi` folder or Pi's `settings.json`.

## Where an extension runs

- In the daemon process, with your permissions. A blocking or crashing extension affects the daemon.
- In every full conversation, for every agent. Extensions are not scoped per agent.
- Never in restricted child runs (delegated runs with a named tool list) or in structured generations (titles, commit messages, rephrasing, drafts).
- Once more, outside any conversation, when Chef builds the model catalog. This load only collects the providers the extension registers; it never receives session events.

## Agent directory

`PI_CODING_AGENT_DIR` and `getAgentDir()` point to `<data>/pi/agent`, not `~/.pi/agent`. An extension's configuration and state files live there, for example `claude-bridge.json`. Chef has no UI for these files yet: edit them by hand. Settings › Extensions shows the folder's path.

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

## Example: pi-claude-bridge

1. Install `npm:pi-claude-bridge` in Settings › Extensions. Its `claude-bridge/*` models appear in the model picker.
2. The bridge drives Claude Code with its own sign-in. If Claude Code isn't signed in, the thread fails with Claude Code's message, such as "Not logged in · Please run /login".
3. Optional settings go in `<data>/pi/agent/claude-bridge.json`.
4. Install `npm:pi-claude-bridge-askclaude` to give threads on other providers an `AskClaude` tool.
