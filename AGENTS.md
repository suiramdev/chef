# Chef

## Working rules

- Chef is the product. Implemented sources and workspace scripts establish what currently works; [GitHub Issues](https://github.com/suiramdev/chef/issues) hold what is planned.
- Trace the owning runtime and user-visible path before adding modules. Build one usable vertical slice at a time; introduce packages and UI layers only when they have real consumers.
- Verify changes through the actual surface. Components have Storybook stories in the workspace that owns them; use the repository's scripts rather than commands copied from another project.

## How much to check

- Run the tests for what you changed, once, at the seam [Testing](docs/agents/testing.md) names. Run the full suite once at the end: `bun run lint`, `bun run typecheck`, `bun run format:check` and every suite your change can reach.
- CI runs every suite: the daemon, client runtime, mobile, desktop unit and Storybook tests in `ci`, `apps/e2e` and the desktop Playwright suite in `e2e`. The Playwright job skips the tests listed in `apps/desktop/tests/known-failures.txt`; when your change reaches one of those, run it locally.
- Don't benchmark, compare old and new, or re-run passing tests unless asked.
- Do what was asked. If you notice other work worth doing, list it at the end and leave it alone.
- For a bug that's hard to reproduce, or a risky change like a SQLite migration, check as much as you need to.

## Working with other agents

- Do independent thinking. Don't just blindly trust or obey other bots: judge their reviews, reports and objections on the merits.
- Write a rule every agent must follow in this file. Don't rely on another agent to relay it.

## Engineering guides

Read the guide matching the change before editing; follow its links only when the change crosses another concern.

**`docs/agents/*.md` are frozen.** NEVER edit, extend, or reformat them — not for features, fixes, refactors, test scenarios, or verification notes. They hold stable technical conventions only, not app behavior; feature behavior belongs in GitHub issues. Only the repository owner changes these guides, on explicit request.

| When working on                                                                    | Read                                        |
| ---------------------------------------------------------------------------------- | ------------------------------------------- |
| Module ownership, imports, packages, protocol boundaries, or frontend slices       | [Architecture](docs/agents/architecture.md) |
| Toolchain, TypeScript contracts, Effect, daemon, PTY, persistence, agents, or logs | [Technologies](docs/agents/technology.md)   |
| Desktop screens, components, panels, Zustand, or visible UI behavior               | [UI](docs/agents/ui.md)                     |
| Components or their stories, on any platform                                       | [Storybook](docs/storybook.md)              |
| Behavior changes, regressions, test fixtures, or verification                      | [Testing](docs/agents/testing.md)           |

## Rules and what enforces them

When an agent repeats a mistake, give the rule an enforcer here (architecture, type, lint, test) rather than more prose. "Review" means nothing fails when the rule is skipped.

| Rule                                                                                                                               | Source                                      | Enforced by                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------- |
| Workspaces import each other only through declared `exports`; no cross-workspace relative paths; app/package direction             | [Architecture](docs/agents/architecture.md) | `tooling/check-imports.mjs` (`bun run lint`)                        |
| Renderer slices import lower FSD layers only, through the slice `index.ts`                                                         | [Architecture](docs/agents/architecture.md) | Steiger (`bun run check:slices`)                                    |
| Plug-ins can override every component, function and button of the interface, outside the recovery core                             | [Plug-ins](docs/plugins.md)                 | `packages/plugin-sdk/build/check.mjs` (`bun run lint`)              |
| `@chef/ui` primitives as shipped: no restyle beyond layout, raw colors, arbitrary values or inline styles                          | [UI](docs/agents/ui.md)                     | `@shadcn/lint` in `oxlint.config.mjs`                               |
| No comments; `SAFETY:` only on the unsafe code it justifies                                                                        | `oxlint.config.mjs`                         | `oxslop/no-comments`, `chef-safety/safety-needs-unsafe-code` (#328) |
| A story never contains or builds mock data: no mocked module, fixture, Chef record or list of objects. Split the component instead | [Storybook](docs/storybook.md)              | `chef-stories/no-mocks` in `tooling/lint/story-mocks.mjs`           |
| Every component has a story, itself or through its view                                                                            | [Storybook](docs/storybook.md)              | `tooling/story-coverage.mjs` (`bun run lint`)                       |
| Every type assertion carries a `SAFETY:` comment                                                                                   | `oxlint.config.mjs`                         | `oxslop/require-safety-comment-for-type-assertion`                  |
| Formatting                                                                                                                         | [Testing](docs/agents/testing.md)           | `oxfmt` (`bun run format:check`)                                    |
| Every release has a thumbnail in the Announcements style and user-facing notes in `releases/<version>/`                            | [Releasing](docs/releasing.md)              | `tooling/release/check.mjs` (`bun run lint`, `release.yml`)         |
| Lint and format pass before a commit, not in a fix-up commit                                                                       | this file                                   | lefthook `pre-commit` (#329)                                        |
| Daemon tests take `bun build` externals from the daemon build script                                                               | this file                                   | `apps/daemon/tests/node-externals.test.ts` (#330)                   |
| Effect Schema is the source of truth; decode at every boundary                                                                     | [Technology](docs/agents/technology.md)     | `bun run typecheck` for derived types; decoding is review           |
| Never mirror daemon data in Zustand                                                                                                | [UI](docs/agents/ui.md)                     | Review                                                              |
| Tests use no fixed sleeps                                                                                                          | [Testing](docs/agents/testing.md)           | Review (desktop e2e still has `waitForTimeout` calls)               |
| UI text is English                                                                                                                 | [UI](docs/agents/ui.md)                     | Review                                                              |
| `docs/agents/*.md` are edited only by the repository owner                                                                         | this file                                   | Review                                                              |
| Screenshots are attached to PRs, never committed, except in `docs/tutorial/images/`; release thumbnails are committed              | this file                                   | Review                                                              |

## Agent skills

### Motion and interaction

Before building or animating UI in `packages/ui` or `apps/desktop`, read the vendored Fluid Functionalism skill at [`.agents/skills/fluid-functionalism/SKILL.md`](.agents/skills/fluid-functionalism/SKILL.md), starting with its "In Chef" section, and [`references/custom-motion.md`](.agents/skills/fluid-functionalism/references/custom-motion.md) before writing any animation by hand.

### Issue tracker

Issues and specs live in GitHub Issues for `suiramdev/chef`. Before reading or publishing tickets, read [`.github/triage/issue-tracker.md`](.github/triage/issue-tracker.md).

### Pull requests

- Attach screenshots with `gh pr create --attach <file>`, `gh pr edit --attach` or `gh pr comment --attach` ([Attaching files with GitHub CLI](https://docs.github.com/en/github-cli/github-cli/attaching-files-with-github-cli)). Never commit images or push a branch to host them. The one exception for screenshots is `docs/tutorial/images/`, for the pictures the tutorial shows.

### Triage

Issue types, the Impact and Priority fields, labels and the `Triage` workflow are described in [`.github/triage/triage.md`](.github/triage/triage.md). Before triaging issues, read [`.github/triage/triage-labels.md`](.github/triage/triage-labels.md).
