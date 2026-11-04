# Technology

Read before touching the toolchain, daemon, protocol, persistence, processes, agents, or logs. See [Architecture](architecture.md) for ownership.

## Stack

| Concern           | Choice                                                                                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tooling           | TypeScript strict, Bun, Turborepo, Oxlint (oxslop, `@shadcn/lint`), Oxfmt                                                                                              |
| Desktop           | Electron, electron-vite, `@electron/packager`                                                                                                                          |
| Renderer          | React, Vite, TanStack Router, Tailwind CSS v4, shadcn/ui on Base UI, vendored AgentUI, Zustand                                                                         |
| Panels and review | `react-resizable-panels`, xterm.js, `@pierre/diffs`                                                                                                                    |
| Core              | Effect, Effect Schema                                                                                                                                                  |
| Daemon            | Node.js, `node-pty`                                                                                                                                                    |
| Storage           | SQLite via `@effect/sql`                                                                                                                                               |
| Logging           | evlog                                                                                                                                                                  |
| Local tools       | `git`, `gh`, `glab`, `tea`, `fj` CLIs with their own auth                                                                                                              |
| Agents            | Pi embedded in the daemon via `@earendil-works/pi-coding-agent` (exact pin), behind the neutral engine contract; MCP through Pi's built-in extension                  |
| Tests             | Playwright on Electron, e2e agentic suite, Bun test, Storybook + Vitest                                                                                                |

Add a library only for a real need.

## Rules

- Effect Schema is the single source of truth for data crossing protocol and storage; derive TS types from it and decode at boundaries.
- The daemon is authoritative and outlives the window. Cancellation and cleanup must reach child processes.
- The orchestrator talks to engines only through the engine contract (`EngineDriver`); the renderer never sees native agent formats.
- Persist events before or with publishing them; a live stream is not history.
- One structured evlog event per operation. Never log tokens, secrets, private prompts, or raw sensitive output.
- No SDK or secret in the renderer. Model-provider credentials, MCP secrets and MCP OAuth tokens are sealed in Chef's SQLite through `SecretStore`, never in `~/.pi`.
- Embedded Pi loads no workspace or `~/.pi` extensions, settings, skills, prompts, themes, or `mcp.json`; Chef features reach it as inline extensions and custom tools, and Chef supplies its skills and MCP servers.
- Never route a Claude subscription through Pi or ship extensions that impersonate another vendor's client; Pi's `anthropic` provider accepts only an API key.

## Runtime notes

- Dev data lives in `.chef-dev/` at the checkout root, or `CHEF_DATA_DIR` for isolated runs.
- The packaged daemon runs on system Node outside ASAR; native modules (`better-sqlite3`, `node-pty`) target that Node ABI, not Electron's. Pi needs Node ≥ 22.19 and loads lazily, so an older Node only disables Pi.
