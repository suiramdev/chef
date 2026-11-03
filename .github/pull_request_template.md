<!--
Title: conventional commit, e.g. `feat(desktop): reorder page tabs by drag` or `fix(daemon): ...`.
Keep every section. Delete these comments before opening the PR.
-->

## Summary

<!--
What changes for the user or the codebase, and why. Lead with the behavior, then the mechanics.
- One bullet per notable decision, edge case, or thing deliberately left untouched.
- For structural changes, a short `text`/`diff` sketch of the touched components or call path helps reviewers.
- Link issues: `Fixes #123`, `Supersedes #456`.
-->

## Evidence

<!--
Show that it works. Paste results, not just command names.
- UI changes: **Before:** / **After:** screenshot or GIF.
- Tests: the commands you ran and their outcome (`bun test ...  5 pass`, playwright specs, `bun run lint`, `bun run typecheck`, `bun run format:check`).
- **Not run:** anything you couldn't check and why. Ask for a manual check if needed.
-->

- **Before:**

  **After:**

- Tests:

  ```text

  ```

- **Not run:**

## Merge Danger

**Door:** two-way <!-- or one-way: migration, new persisted shape, protocol change, or user data that can't be recovered -->

<!-- Why it can or can't be reverted cleanly: schema, persisted state, protocol, user data. -->

**Blast Radius:** <!-- area(s) touched, e.g. cosmetic, small, conversations, threads, composer -->

<!-- What else could break: shared components, changed props or commands, behavior changes for other clients (mobile, remote), known gaps. -->
