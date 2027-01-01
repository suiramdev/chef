# 1. Your first mission

This step stays in the app. The screenshots come from the real app, with a small sample project called Cookbook. A scripted stand-in plays the AI model, so the timings are much shorter than with a real one.

## Before you start

1. [Install Chef](../../README.md#install). You also need `git` and a coding CLI, such as Claude Code or Codex.
2. Connect that CLI in **Settings > Models**.
3. Add a project: the folder button next to **Missions** in the sidebar. Choose a Git repository on your computer.

## Describe the work

Open **New mission** and say what you want, in your own words.

![The New mission page. The prompt asks to change the number of servings on a recipe. Under it, New worktree and main are selected.](images/01-new-mission.png)

Three choices sit around the prompt:

- **The project**, in the title: Cookbook.
- **The model**, inside the box: Claude Opus.
- **Where the agent works**, under the box: **New worktree**, starting from `main`.

A new worktree gives the mission its own folder and branch, so your own folder isn't changed. That is also why several missions can work on one repository at once:

```mermaid
flowchart TB
  Repo[("Cookbook's Git history")]
  Repo --> Main["Your folder<br/>branch: main"]
  Repo --> A["Mission 1's folder<br/>branch: feat/scale-recipes"]
  Repo --> B["Mission 2's folder<br/>branch: fix/login-race"]
```

You can also let the agent work directly in your folder. Its changes then mix with yours.

## Answer when it asks

Chef gives the mission a title and a branch name, and Dev starts. This mission is set to ask first, so Dev stops before it writes a file.

![The mission waits for approval. A card named Edit file shows the path of src/scale.ts, with the buttons Deny, Always allow and Allow once.](images/02-approval.png)

- **Allow once** accepts this action only.
- **Always allow** also remembers a rule, described on the left: here, "File edits in cookbook".
- **Deny** refuses. The agent is told, and can try something else.

How often Chef asks depends on the approval mode:

| Mode     | Chef asks                                                                                                |
| -------- | -------------------------------------------------------------------------------------------------------- |
| **Ask**  | Before each command, file edit or outside tool, unless you have already allowed it for good              |
| **Auto** | Only before risky actions, such as a force push, `sudo`, or an edit in your original folder. The default |
| **YOLO** | Never for permission. The agent can do anything you can                                                  |

In every mode, an agent can still ask you a question about the work itself.

## Read what it did

When the work is done, open **Worked for 1s** to see each step.

![The finished mission. The steps are: sent a message, read RecipePage.tsx, created scale.ts, created RecipePage.tsx, ran git diff --stat, sent a message.](images/03-conversation.png)

You can keep writing in the same mission. You can also write while the agent works, and it gets your message as it goes.

## Review and commit

Open the mission sidebar, with the button at the top right, then **Changes**.

![The Changes tab. It lists two changed files, shows the diff of RecipePage.tsx, and has a commit message box with a Commit all button.](images/04-changes.png)

This is the Git diff of the mission's folder. Stage, discard or commit here. If the repository is on a forge, such as GitHub or GitLab, you can also open a pull request from Chef.

**Terminal**, at the bottom, opens a shell in the same folder. Use it to run the code yourself before you commit.

![The terminal shows the output of git status: the branch feat/scale-recipes, RecipePage.tsx modified and scale.ts new.](images/05-terminal.png)

Now look at what Git sees. This is the output of `git worktree list` for this example, with shorter paths:

```text
~/cookbook                            4690e81 [main]
<data>/worktrees/dc827a5b…/cookbook   4690e81 [feat/scale-recipes]
```

Both folders are on the same commit, because nothing is committed yet. Your folder on `main` is untouched.

## Check yourself

1. You close the window while Dev works. What happens?
2. You don't like the result. What do you have to undo in your own folder?

<details>
<summary>Answers</summary>

1. Dev keeps working. The daemon runs it, not the window. If Dev needs an approval, it waits for you.
2. Nothing. The changes are only in the mission's folder and on its branch.

</details>

Next: [2. The parts](2-the-parts.md)
