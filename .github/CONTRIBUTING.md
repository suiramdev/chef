# Contributing to Chef

New to the code? [How Chef works](../docs/tutorial/README.md) follows one request from the app to the code, in five steps.

The steps to contribute live in the repository:

1. [Get it running](../README.md#get-it-running): get a working development setup.
2. [Architecture](../docs/agents/architecture.md), [technology](../docs/agents/technology.md) and [UI](../docs/agents/ui.md): the rules the checks enforce.
3. [Testing](../docs/agents/testing.md): run `bun run lint`, `bun run typecheck` and `bun run format:check`, plus the tests your change needs.
4. Open a pull request: pull requests target `dev` and use every section of the [pull request template](pull_request_template.md).

Releases are done by maintainers, as [Releasing](../docs/releasing.md) describes. Do not tag, and do not bump a version unless a maintainer asks.

## License of your contributions

Chef is licensed under the [AGPL-3.0-only](../LICENSE), with an [exception for plug-ins](../PLUGIN-EXCEPTION.md). By opening a pull request, you agree to license your contribution under the same license and exception, and you confirm that you have the right to do so. If an employer or a client may own your work, get their agreement first. You keep your copyright.

A change to a part that has its own license is under that part's license. Marketplace agents, skills and plug-ins are in [chef-catalog](https://github.com/suiramdev/chef-catalog): open pull requests for them there.

## Working on an Issue

Anyone can contribute, and you do not need to be a maintainer or ask first to open a pull request for a fix. For an issue that is already open, this is how work is shared.

**Find something to do.** Issues labelled [`good first issue`](https://github.com/suiramdev/chef/labels/good%20first%20issue) are small and fully specified, a good place to start. Issues labelled [`help wanted`](https://github.com/suiramdev/chef/labels/help%20wanted) are fully specified and open to anyone. Both labels mean the spec is complete: the issue states the context, the expected behavior, the acceptance criteria and the files to start from. An issue with a **Still to define** list still has open questions, so it carries neither label yet. You can help by proposing an answer in a comment.

**Claim an issue.** Comment on it to say you will take it. A maintainer assigns it to you, usually within a few days. Wait for the assignment before you invest a lot of time, so two people do not build the same thing. Claim one issue at a time while you are new.

**Keep the claim alive.** Open a draft pull request early, or leave a short update when you are stuck. A claim with no pull request and no update for 14 days is stale: a maintainer asks for news, and if there is none, unassigns you and opens the issue to others. That is routine, and you are welcome to claim it again later.

**Open the pull request.** Write `Closes #n` in the Notes of the pull request, and check each acceptance criterion of the issue before you ask for a review. Attach screenshots with `gh pr edit --attach <file>`; never commit images or push a branch to host them, except the pictures of the tutorial, in `docs/tutorial/images/`. If the spec turns out to be wrong or incomplete, say so in the issue instead of guessing.

**Report something new.** Use the [issue forms](https://github.com/suiramdev/chef/issues/new/choose). A maintainer sets the type, the labels and the Impact and Priority fields, and the `Triage` workflow suggests them and lists what is missing from the description. If you can specify the work completely, use the **Specified task** form. The triage rules are in [`.github/triage/triage.md`](triage/triage.md).
