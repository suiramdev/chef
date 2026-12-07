# Chef

## Working rules

- Chef is the product. The [initial spec](https://github.com/Romariin/chef-new/issues/1) describes the target; implemented sources and workspace scripts establish what currently works.
- Trace the owning runtime and user-visible path before adding modules. Build one usable vertical slice at a time; introduce packages and UI layers only when they have real consumers.
- Verify changes through the actual surface. UI primitives use the shared package's Storybook stories; use the repository's scripts rather than commands copied from another project.

## Engineering guides

Read the guide matching the change before editing; follow its links only when the change crosses another concern.

**`docs/agents/*.md` are frozen.** NEVER edit, extend, or reformat them — not for features, fixes, refactors, test scenarios, or verification notes. They hold stable technical conventions only, not app behavior; feature behavior belongs in GitHub issues. Only the repository owner changes these guides, on explicit request.

| When working on                                                                    | Read                                        |
| ---------------------------------------------------------------------------------- | ------------------------------------------- |
| Module ownership, imports, packages, protocol boundaries, or frontend slices       | [Architecture](docs/agents/architecture.md) |
| Toolchain, TypeScript contracts, Effect, daemon, PTY, persistence, agents, or logs | [Technologies](docs/agents/technology.md)   |
| Desktop screens, components, panels, Zustand, or visible UI behavior               | [UI](docs/agents/ui.md)                     |
| Behavior changes, regressions, test fixtures, or verification                      | [Testing](docs/agents/testing.md)           |

## Rules and what enforces them

When an agent repeats a mistake, give the rule an enforcer here (architecture, type, lint, test) rather than more prose. "Review" means nothing fails when the rule is skipped.

| Rule                                                                                                                   | Source                                      | Enforced by                                                         |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------- |
| Workspaces import each other only through declared `exports`; no cross-workspace relative paths; app/package direction | [Architecture](docs/agents/architecture.md) | `tooling/check-imports.mjs` (`bun run lint`)                        |
| Renderer slices import lower FSD layers only, through the slice `index.ts`                                             | [Architecture](docs/agents/architecture.md) | Steiger (`bun run check:slices`)                                    |
| `@chef/ui` primitives as shipped: no restyle beyond layout, raw colors, arbitrary values or inline styles              | [UI](docs/agents/ui.md)                     | `@shadcn/lint` in `oxlint.config.mjs`                               |
| No comments; `SAFETY:` only on the unsafe code it justifies                                                            | `oxlint.config.mjs`                         | `oxslop/no-comments`, `chef-safety/safety-needs-unsafe-code` (#328) |
| Every type assertion carries a `SAFETY:` comment                                                                       | `oxlint.config.mjs`                         | `oxslop/require-safety-comment-for-type-assertion`                  |
| Formatting                                                                                                             | [Testing](docs/agents/testing.md)           | `oxfmt` (`bun run format:check`)                                    |
| Lint and format pass before a commit, not in a fix-up commit                                                           | this file                                   | lefthook `pre-commit` (#329)                                        |
| Daemon tests take `bun build` externals from the daemon build script                                                   | this file                                   | `apps/daemon/tests/node-externals.test.ts` (#330)                   |
| Effect Schema is the source of truth; decode at every boundary                                                         | [Technology](docs/agents/technology.md)     | `bun run typecheck` for derived types; decoding is review           |
| Never mirror daemon data in Zustand                                                                                    | [UI](docs/agents/ui.md)                     | Review                                                              |
| Tests use no fixed sleeps                                                                                              | [Testing](docs/agents/testing.md)           | Review (desktop e2e still has `waitForTimeout` calls)               |
| UI text is English                                                                                                     | [UI](docs/agents/ui.md)                     | Review                                                              |
| `docs/agents/*.md` are edited only by the repository owner                                                             | this file                                   | Review                                                              |
| Screenshots are attached to PRs, never committed                                                                       | this file                                   | Review                                                              |

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues for `suiramdev/chef`. Before reading or publishing tickets, read [`.github/triage/issue-tracker.md`](.github/triage/issue-tracker.md).

### Pull requests

- Attach screenshots with `gh pr create --attach <file>`, `gh pr edit --attach` or `gh pr comment --attach` ([Attaching files with GitHub CLI](https://docs.github.com/en/github-cli/github-cli/attaching-files-with-github-cli)). Never commit images or push a branch to host them.

### Triage

Issue types, the Impact and Priority fields, labels and the `Triage` workflow are described in [`.github/triage/triage.md`](.github/triage/triage.md). Before triaging issues, read [`.github/triage/triage-labels.md`](.github/triage/triage-labels.md).
