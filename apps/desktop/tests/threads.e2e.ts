import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  mkdir,
  readFile,
  readdir,
  realpath,
  rmdir,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import type { ConversationEvent, DiffSession, Project, TerminalSession } from "@chef/domain";
import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Schema } from "effect";
import type { Locator, Page } from "playwright";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";

function git(repository: string, ...args: string[]) {
  return execFileSync("git", ["-C", repository, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  }).trim();
}

function commit(repository: string, message: string) {
  git(
    repository,
    "-c",
    "user.name=Chef test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "-m",
    message,
  );
}

async function commitFixture(repository: string, content = "Committed content\n") {
  execFileSync("git", ["init", "--initial-branch=main", repository]);
  await writeFile(path.join(repository, "README.txt"), content);
  git(repository, "add", "README.txt");
  commit(repository, "Fixture");
}

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected snapshot");
  return reply.snapshot;
}

async function project(window: Page, repositories: string[]): Promise<Project> {
  const reply = await request(window, {
    type: "create-project",
    name: "Product",
    sources: repositories.map((repository) => ({ type: "local", path: repository })),
  });

  if (reply.type !== "project-created") throw new Error("Expected Project creation");
  const created = reply.snapshot.projects.find((item) => item.id === reply.projectId);

  if (!created) throw new Error("Expected registered Project");
  return created;
}

async function events(window: Page, threadId: string): Promise<ConversationEvent[]> {
  const collected: ConversationEvent[] = [];
  let cursor = 0;

  for (;;) {
    const reply = await request(window, { type: "conversation", threadId, after: cursor });

    if (reply.type !== "conversation-state") throw new Error("Expected conversation replay");

    expect(reply.events.length).toBeLessThanOrEqual(128);

    collected.push(...reply.events);

    if (reply.cursor >= reply.watermark) return collected;

    expect(reply.cursor).toBeGreaterThan(cursor);

    cursor = reply.cursor;
  }
}

async function finished(window: Page, threadId: string, status = "completed") {
  await expect
    .poll(
      async () =>
        (await events(window, threadId)).filter((event) => event.type === "run-status").at(-1)
          ?.status,
      { timeout: 20000 },
    )
    .toBe(status);

  return (await snapshot(window)).threads.find((item) => item.id === threadId)!;
}

async function start(
  window: Page,
  selected: Project,
  prompt: string,
  repositoryIds: string[],
  mode: "worktree" | "checkout" = "worktree",
) {
  const reply = await request(window, {
    type: "start-conversation",
    projectId: selected.id,
    harnessId: "claude",
    mode,
    prompt,
    repositoryIds,
  });

  if (reply.type !== "conversation-started")
    throw new Error("Expected durable conversation reservation: " + JSON.stringify(reply));

  expect(reply.snapshot.threads.find((thread) => thread.id === reply.threadId)?.projectId).toBe(
    selected.id,
  );

  return reply.threadId;
}

async function workspaceEntries(directory: string) {
  try {
    return await readdir(path.join(directory, "worktrees"));
  } catch (cause) {
    if (Schema.is(Schema.Struct({ code: Schema.Literal("ENOENT") }))(cause)) return [];
    throw cause;
  }
}

test("Thread changes read external edits from the selected workspace and never retain another Thread's diff", async () => {
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    const repositories = ["frontend", "backend"].map((name) => path.join(desktop.directory, name));

    for (const repository of repositories)
      await commitFixture(
        repository,
        repository.endsWith("backend") ? "Original line\nUnchanged line\n" : undefined,
      );

    const window = await desktop.launch({
      PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    });

    const selected = await project(window, repositories);
    const threadId = await start(
      window,
      selected,
      "Review the mentioned Repository workspaces",
      selected.repositories.map((item) => item.id),
    );

    const thread = await finished(window, threadId);
    const frontend = selected.repositories.find((item) => item.name === "frontend")!;
    const backend = selected.repositories.find((item) => item.name === "backend")!;
    const frontendWorkspace = thread.workspaces.find((item) => item.repositoryId === frontend.id)!;
    const backendWorkspace = thread.workspaces.find((item) => item.repositoryId === backend.id)!;
    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, thread.id);

    const changesTab = window.getByRole("tab", { name: "Changes", exact: true });

    await expect(changesTab).toBeVisible();

    await changesTab.click();
    const changes = window.getByRole("region", { name: "Git changes", exact: true });

    await expect(
      changes.getByText("Choose a workspace to review its changes.", { exact: true }),
    ).toBeVisible();

    await window.getByRole("combobox", { name: "Panel workspace", exact: true }).click();
    await window.getByRole("option", { name: frontend.name, exact: true }).click();

    await expect(changes.getByText("No changes in this workspace.", { exact: true })).toBeVisible();

    await writeFile(
      path.join(frontendWorkspace.workspacePath, "README.txt"),
      "Edited outside Chef\n",
    );

    await writeFile(
      path.join(backendWorkspace.workspacePath, "backend.txt"),
      "Backend-only change\n",
    );

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();
    await changes.getByRole("button", { name: /^README\.txt — (Staged|Working tree)$/ }).click();
    const diff = changes.getByRole("region", { name: "File diff", exact: true });

    await expect(diff).toContainText(/Committed\scontent/);
    await expect(diff).toContainText(/Edited\soutside\sChef/);
    await expect(
      changes.getByRole("button", { name: "backend.txt — Working tree", exact: true }),
    ).toHaveCount(0);

    await diff.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("thread-tracked-file-diff.png"));

    await window.getByRole("combobox", { name: "Panel workspace", exact: true }).click();
    await window.getByRole("option", { name: backend.name, exact: true }).click();

    await expect(
      changes.getByRole("button", { name: /^README\.txt — (Staged|Working tree)$/ }),
    ).toHaveCount(0);

    await expect(diff).toHaveCount(0);

    await changes.getByRole("button", { name: "backend.txt — Working tree", exact: true }).click();

    await expect(diff).toContainText(/Backend-only\schange/);
    await expect(diff).not.toContainText(/Edited\soutside\sChef/);

    await diff.scrollIntoViewIfNeeded();

    await desktop.screenshot(test.info().outputPath("thread-workspace-diff.png"));

    await writeFile(
      path.join(backendWorkspace.workspacePath, "README.txt"),
      "Edited line\r\nUnchanged line\r\n",
    );

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();
    await changes.getByRole("button", { name: "README.txt — Working tree", exact: true }).click();

    await expect(diff).toContainText(/Original\sline/);
    await expect(diff).toContainText(/Edited\sline/);
    await expect(diff).toContainText(/Unchanged\sline/);

    const crlfDiff = await request(window, {
      type: "workspace-file-diff",
      threadId,
      repositoryId: backend.id,
      path: "README.txt",
      staged: false,
    });

    expect(crlfDiff).toMatchObject({
      type: "workspace-file-diff",
      diff: {
        original: "Original line\nUnchanged line\n",
        modified: "Edited line\r\nUnchanged line\r\n",
      },
    });

    await diff.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("thread-crlf-file-diff.png"));

    const outside = path.join(desktop.directory, "outside.txt");
    await writeFile(outside, "Outside contents must not be read\n");
    await symlink(outside, path.join(backendWorkspace.workspacePath, "link.txt"));
    await writeFile(
      path.join(backendWorkspace.workspacePath, "binary.dat"),
      Buffer.from([0, 1, 2]),
    );

    const linkDiff = await request(window, {
      type: "workspace-file-diff",
      threadId,
      repositoryId: backend.id,
      path: "link.txt",
      staged: false,
    });

    expect(linkDiff).toMatchObject({
      type: "workspace-file-diff",
      diff: { original: "", modified: outside },
    });

    const forbidden = await request(window, {
      type: "workspace-file-diff",
      threadId,
      repositoryId: backend.id,
      path: "../outside.txt",
      staged: false,
    });

    expect(forbidden).toMatchObject({ type: "error" });

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();
    await changes.getByRole("button", { name: "binary.dat — Working tree", exact: true }).click();

    await expect(diff).toContainText("This file contains binary or non-UTF-8 data.");

    await writeFile(
      path.join(backendWorkspace.workspacePath, "large.txt"),
      Buffer.alloc(2 * 1024 * 1024 + 1, 65),
    );

    git(backendWorkspace.workspacePath, "add", "large.txt");
    const largeDiff = await request(window, {
      type: "workspace-file-diff",
      threadId,
      repositoryId: backend.id,
      path: "large.txt",
      staged: true,
    });

    expect(largeDiff).toMatchObject({
      type: "error",
      message: "This file is too large to display (maximum 2 MiB). Review it in your local editor.",
    });

    git(backendWorkspace.workspacePath, "rm", "--cached", "large.txt");

    git(frontendWorkspace.workspacePath, "add", "README.txt");
    await writeFile(
      path.join(frontendWorkspace.workspacePath, "README.txt"),
      "Working-tree-only change\n",
    );

    await window.getByRole("combobox", { name: "Panel workspace", exact: true }).click();
    await window.getByRole("option", { name: frontend.name, exact: true }).click();

    await expect(
      changes.getByRole("button", { name: /^README\.txt — (Staged|Working tree)$/ }),
    ).toHaveCount(2);

    await changes.getByRole("button", { name: "README.txt — Staged", exact: true }).click();

    await expect(diff).toContainText(/Committed\scontent/);
    await expect(diff).toContainText(/Edited\soutside\sChef/);
    await expect(diff).not.toContainText(/Working-tree-only\schange/);

    await changes.getByRole("button", { name: "README.txt — Working tree", exact: true }).click();

    await expect(diff).toContainText(/Edited\soutside\sChef/);
    await expect(diff).toContainText(/Working-tree-only\schange/);

    const stagedDiff = await request(window, {
      type: "workspace-file-diff",
      threadId,
      repositoryId: frontend.id,
      path: "README.txt",
      staged: true,
    });

    expect(stagedDiff).toMatchObject({
      type: "workspace-file-diff",
      diff: { original: "Committed content\n", modified: "Edited outside Chef\n" },
    });

    await writeFile(
      path.join(frontendWorkspace.workspacePath, "README.txt"),
      "Committed content\n",
    );

    git(frontendWorkspace.workspacePath, "add", "README.txt");
    git(frontendWorkspace.workspacePath, "mv", "README.txt", "renamed.txt");
    const renamed = await request(window, {
      type: "workspace-file-diff",
      threadId,
      repositoryId: frontend.id,
      path: "renamed.txt",
      staged: true,
    });

    expect(renamed).toMatchObject({
      type: "workspace-file-diff",
      diff: {
        file: { path: "renamed.txt", originalPath: "README.txt", status: "renamed", staged: true },
        original: "Committed content\n",
        modified: "Committed content\n",
      },
    });

    const backendBranch = git(backendWorkspace.workspacePath, "symbolic-ref", "--short", "HEAD");

    await writeFile(
      path.join(backendWorkspace.workspacePath, "README.txt"),
      "Original line\nUnchanged line\n",
    );

    await mkdir(path.join(backendWorkspace.workspacePath, "nested"));
    git(backendWorkspace.workspacePath, "mv", "README.txt", "nested/README.txt");
    commit(backendWorkspace.workspacePath, "Move the conflicted file into a directory");

    git(backendWorkspace.workspacePath, "checkout", "-b", "fixture-delete");
    git(backendWorkspace.workspacePath, "rm", "nested/README.txt");
    commit(backendWorkspace.workspacePath, "Delete on the other branch");
    git(backendWorkspace.workspacePath, "checkout", backendBranch);
    await writeFile(
      path.join(backendWorkspace.workspacePath, "nested/README.txt"),
      "Ours survives in the index\n",
    );

    git(backendWorkspace.workspacePath, "add", "nested/README.txt");
    commit(backendWorkspace.workspacePath, "Modify on the Thread branch");
    const merge = spawnSync(
      "git",
      [
        "-C",
        backendWorkspace.workspacePath,
        "-c",
        "user.name=Chef test",
        "-c",
        "user.email=test@example.invalid",
        "merge",
        "--no-edit",
        "fixture-delete",
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_SYSTEM: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
        },
      },
    );

    expect(merge.status).toBe(1);

    await unlink(path.join(backendWorkspace.workspacePath, "nested/README.txt"));
    await rmdir(path.join(backendWorkspace.workspacePath, "nested"));
    const conflict = await request(window, {
      type: "workspace-file-diff",
      threadId,
      repositoryId: backend.id,
      path: "nested/README.txt",
      staged: false,
    });

    expect(conflict).toMatchObject({
      type: "workspace-file-diff",
      diff: {
        file: { status: "conflicted", staged: false },
        original: "Ours survives in the index\n",
        modified: "",
      },
    });

    const cleanId = await start(
      window,
      selected,
      "Review the unchanged checkout",
      [frontend.id],
      "checkout",
    );

    const clean = await finished(window, cleanId);
    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, clean.id);

    await window.getByRole("tab", { name: "Changes", exact: true }).click();

    await expect(changes.getByText("No changes in this workspace.", { exact: true })).toBeVisible();
    await expect(diff).toHaveCount(0);

    const empty = await project(window, []);
    const emptyId = await start(window, empty, "fixture:no-repositories", []);
    await finished(window, emptyId);
    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, emptyId);

    await window.getByRole("tab", { name: "Changes", exact: true }).click();

    await expect(
      changes.getByText(
        "This thread has no prepared workspace. Git changes need a Repository workspace.",
        { exact: true },
      ),
    ).toBeVisible();

    await expect(diff).toHaveCount(0);
  });
});

for (const repositoryCount of [1, 2]) {
  test(`conversation Threads expose terminal opening with ${repositoryCount} prepared workspaces`, async () => {
    test.skip(process.platform === "win32", "Uses a real POSIX shell and controlled Claude CLI");
    await withDesktop(async (desktop) => {
      const fixture = await installClaudeFixture(desktop.directory);
      const repositories = Array.from({ length: repositoryCount }, (_, index) =>
        path.join(desktop.directory, `terminal-repository-${index}`),
      );

      for (const repository of repositories) await commitFixture(repository);
      const environment = {
        PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
        CHEF_FIXTURE_LOG_FILE: fixture.logFile,
        SHELL: "/bin/sh",
        ENV: "/dev/null",
      };

      let window = await desktop.launch(environment);
      const selected = await project(window, repositories);
      const threadId = await start(
        window,
        selected,
        "Open a shell in the mentioned Repositories",
        selected.repositories.map((item) => item.id),
      );

      const thread = await finished(window, threadId);
      const workspace = thread.workspaces.at(-1)!;
      const repository = selected.repositories.find((item) => item.id === workspace.repositoryId)!;
      await window.evaluate((id) => {
        location.hash = `/threads/${id}`;
      }, thread.id);

      await expect(window.getByRole("heading", { name: thread.name, exact: true })).toBeVisible();

      async function showTerminal() {
        await window.getByRole("tab", { name: "Terminal", exact: true }).click();

        if (repositoryCount > 1) {
          await expect(
            window.getByRole("button", { name: "Open terminal", exact: true }),
          ).toHaveCount(0);

          await window.getByRole("combobox", { name: "Panel workspace", exact: true }).click();
          await window.getByRole("option", { name: repository.name, exact: true }).click();
        }
      }

      async function input(command: string) {
        const textbox = window.getByRole("textbox", { name: "Terminal input", exact: true });

        await expect(textbox).toBeEnabled();

        await textbox.focus();
        await textbox.pressSequentially(command);
        await textbox.press("Enter");
      }

      await showTerminal();
      await window.getByRole("button", { name: "Open terminal", exact: true }).click();
      const stop = () => window.getByRole("button", { name: "Stop terminal", exact: true });

      await expect(stop()).toBeEnabled();

      await input("CHEF_THREAD_STATE=terminal-alive; printf 'workspace:%s\\n' \"$PWD\"");

      await expect(window.locator(".xterm-accessibility-tree")).toContainText(
        `workspace:${workspace.workspacePath}`,
      );

      const terminalSessions = async () =>
        (await snapshot(window)).sessions.filter(
          (item): item is TerminalSession =>
            item.kind === "terminal" && item.threadId === thread.id,
        );

      const [session] = await terminalSessions();

      expect(session?.repositoryId).toBe(repository.id);
      expect(session?.status).toBe("running");

      // Another tab hides the terminal without disposing it or stopping its shell.
      await window.getByRole("tab", { name: "Changes", exact: true }).click();

      await expect(window.getByRole("region", { name: "Git changes", exact: true })).toBeVisible();
      await expect(
        window.getByRole("textbox", { name: "Terminal input", exact: true }),
      ).toHaveCount(0);

      await expect(window.locator(".xterm")).toHaveCount(1);

      expect(await terminalSessions()).toEqual([session]);

      await showTerminal();

      await expect(stop()).toBeEnabled();

      await input("printf 'tab-restored:%s\\n' \"$CHEF_THREAD_STATE\"");

      await expect(window.locator(".xterm-accessibility-tree")).toContainText(
        "tab-restored:terminal-alive",
      );

      await window.getByRole("link", { name: "New thread", exact: true }).click();
      await window.getByRole("link", { name: thread.name, exact: true }).click();
      await showTerminal();

      await expect(stop()).toBeEnabled();
      await expect(window.locator(".xterm-accessibility-tree")).toContainText(
        `workspace:${workspace.workspacePath}`,
      );

      await window.reload();
      await showTerminal();

      await expect(stop()).toBeEnabled();

      await input("printf 'restored:%s\\n' \"$CHEF_THREAD_STATE\"");

      await expect(window.locator(".xterm-accessibility-tree")).toContainText(
        "restored:terminal-alive",
      );

      if (repositoryCount === 1) {
        await desktop.resize(720, 600);
        await window.getByLabel("Message", { exact: true }).scrollIntoViewIfNeeded();

        await expect(window.getByLabel("Message", { exact: true })).toBeInViewport();
        await expect
          .poll(() =>
            window
              .getByRole("region", { name: "Conversation transcript", exact: true })
              .evaluate((element) => element.clientHeight),
          )
          .toBeGreaterThan(0);

        await window
          .getByRole("textbox", { name: "Terminal input", exact: true })
          .scrollIntoViewIfNeeded();

        await expect(
          window.getByRole("textbox", { name: "Terminal input", exact: true }),
        ).toBeInViewport();

        await desktop.screenshot(test.info().outputPath("conversation-terminal-narrow.png"));
        await desktop.resize(1280, 900, 2);
        await stop().scrollIntoViewIfNeeded();

        await expect(stop()).toBeInViewport();
        await expect
          .poll(() => window.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          .toBe(true);

        await desktop.screenshot(test.info().outputPath("conversation-terminal-zoom.png"));
        await desktop.resize(1280, 900);
      }

      await desktop.close();
      window = await desktop.launch(environment);
      await window.evaluate((id) => {
        location.hash = `/threads/${id}`;
      }, thread.id);

      await showTerminal();

      await expect(stop()).toBeEnabled();

      await input("printf 'desktop-restored:%s\\n' \"$CHEF_THREAD_STATE\"");

      await expect(window.locator(".xterm-accessibility-tree")).toContainText(
        "desktop-restored:terminal-alive",
      );

      expect(await terminalSessions()).toEqual([
        expect.objectContaining({ id: session!.id, executionId: session!.executionId }),
      ]);

      expect((await terminalSessions())[0]?.status).toBe("running");

      await stop().click();

      await expect(
        window.getByRole("button", { name: "Open new terminal", exact: true }),
      ).toBeEnabled();

      await window.getByRole("button", { name: "Open new terminal", exact: true }).click();

      await expect(stop()).toBeEnabled();

      const replacement = (await terminalSessions()).at(-1)!;

      expect(replacement.id).not.toBe(session!.id);
      expect(replacement.repositoryId).toBe(repository.id);

      await stop().click();
    });
  });
}

test("Thread panels keep each terminal and diff Session across tabs, resize and Threads, and reopening restores the last Thread and its layout once", async () => {
  test.skip(process.platform === "win32", "Uses a real POSIX shell and controlled Claude CLI");
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    const repositories = ["engine", "docs"].map((name) => path.join(desktop.directory, name));

    for (const repository of repositories) await commitFixture(repository);
    const environment = {
      PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
      SHELL: "/bin/sh",
      ENV: "/dev/null",
    };

    let window = await desktop.launch(environment);
    const selected = await project(window, repositories);
    const engine = selected.repositories.find((item) => item.name === "engine")!;
    const docs = selected.repositories.find((item) => item.name === "docs")!;
    const first = await finished(
      window,
      await start(window, selected, "Work in @engine and @docs", [engine.id, docs.id]),
    );

    const second = await finished(window, await start(window, selected, "Only @docs", [docs.id]));

    const engineWorkspace = first.workspaces.find((item) => item.repositoryId === engine.id)!;
    // Locators belong to one window: bind them again after each relaunch.
    let terminalTab!: Locator;
    let changesTab!: Locator;
    let workspace!: Locator;
    let separator!: Locator;
    let output!: Locator;
    let changes!: Locator;
    let diff!: Locator;

    function bind() {
      terminalTab = window.getByRole("tab", { name: "Terminal", exact: true });
      changesTab = window.getByRole("tab", { name: "Changes", exact: true });
      workspace = window.getByRole("combobox", { name: "Panel workspace", exact: true });
      separator = window.getByRole("separator", { name: "Resize thread panels" });
      output = window.locator(".xterm-accessibility-tree");
      changes = window.getByRole("region", { name: "Git changes", exact: true });
      diff = changes.getByRole("region", { name: "File diff", exact: true });
    }

    bind();
    const layoutOf = async (threadId: string) =>
      (await snapshot(window)).threads.find((item) => item.id === threadId)!.layout;

    async function input(command: string) {
      const textbox = window.getByRole("textbox", { name: "Terminal input", exact: true });

      await expect(textbox).toBeEnabled();

      await textbox.focus();
      await textbox.pressSequentially(command);
      await textbox.press("Enter");
    }

    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, first.id);

    await expect(terminalTab).toHaveAttribute("aria-selected", "true");

    // Several workspaces: the panels wait for an explicit choice, then keep it for the Thread.
    await expect(
      window.getByText("Choose an available workspace before opening a terminal.", {
        exact: true,
      }),
    ).toBeVisible();

    await workspace.click();
    await window.getByRole("option", { name: "engine", exact: true }).click();

    await expect.poll(async () => (await layoutOf(first.id)).repositoryId).toBe(engine.id);

    await window.getByRole("button", { name: "Open terminal", exact: true }).click();
    await input("CHEF_PANEL=kept; printf 'shell:%s\\n' \"$$\"");

    await expect(output).toContainText(/shell:\d+/);

    const shell = /shell:(\d+)/.exec(await output.innerText())![1]!;
    const [terminal] = (await snapshot(window)).sessions.filter(
      (item): item is TerminalSession => item.kind === "terminal" && item.threadId === first.id,
    );

    await writeFile(path.join(engineWorkspace.workspacePath, "README.txt"), "Panel edit\n");

    // Keyboard only: the tab list and the separator are reachable and operable.
    await terminalTab.focus();
    await window.keyboard.press("ArrowRight");
    await window.keyboard.press("Enter");

    await expect(changesTab).toHaveAttribute("aria-selected", "true");
    await expect(changesTab).toBeFocused();

    await changes.getByRole("button", { name: "README.txt — Working tree", exact: true }).click();

    await expect(diff).toContainText(/Panel\sedit/);

    const [review] = (await snapshot(window)).sessions.filter(
      (item): item is DiffSession => item.kind === "diff" && item.threadId === first.id,
    );

    expect(review).toMatchObject({
      repositoryId: engine.id,
      file: { path: "README.txt", staged: false },
    });

    const before = Number(await separator.getAttribute("aria-valuenow"));

    await separator.focus();

    for (let step = 0; step < 3; step += 1) await window.keyboard.press("ArrowUp");

    await expect
      .poll(async () => Number(await separator.getAttribute("aria-valuenow")))
      .not.toBe(before);

    const resized = Number(await separator.getAttribute("aria-valuenow"));

    await expect
      .poll(async () => Math.round((await layoutOf(first.id)).size))
      .toBe(Math.round(100 - resized));

    // Hiding the terminal behind a tab neither disposes it nor stops its shell.
    await terminalTab.click();
    await input('printf \'same:%s:%s\\n\' "$$" "$CHEF_PANEL"');

    await expect(output).toContainText(`same:${shell}:kept`);

    expect(
      (await snapshot(window)).sessions.filter(
        (item) => item.kind === "terminal" && item.threadId === first.id,
      ),
    ).toEqual([terminal]);

    // The diff Session kept its selection while hidden; leaving the Thread on this tab.
    await changesTab.click();

    await expect(diff).toContainText(/Panel\sedit/);

    // Another Thread shows only its own panels.
    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, second.id);

    await expect(window.getByRole("heading", { name: second.name, exact: true })).toBeVisible();
    await expect(window.locator(".xterm")).toHaveCount(0);
    await expect(window.getByRole("button", { name: "Open terminal", exact: true })).toBeVisible();

    await changesTab.click();

    await expect(changes.getByText("No changes in this workspace.", { exact: true })).toBeVisible();
    await expect(diff).toHaveCount(0);

    // Back to the first Thread, its Sessions come back with their identity and selection.
    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, first.id);

    await expect(changesTab).toHaveAttribute("aria-selected", "true");
    await expect(diff).toContainText(/Panel\sedit/);

    await desktop.screenshot(test.info().outputPath("thread-panels-changes.png"));

    // Reopening without a route restores the last Thread once, with its tab, split and workspace.
    await desktop.close();
    window = await desktop.launch(environment);
    bind();

    await expect(window).toHaveURL(new RegExp(`#/threads/${first.id}$`));
    await expect(changesTab).toHaveAttribute("aria-selected", "true");
    await expect(workspace).toHaveText("engine");
    await expect(diff).toContainText(/Panel\sedit/);
    await expect
      .poll(async () => Math.round(Number(await separator.getAttribute("aria-valuenow"))))
      .toBe(Math.round(resized));

    expect((await snapshot(window)).sessions.filter((item) => item.threadId === first.id)).toEqual(
      [terminal, review!].map((item) => expect.objectContaining({ id: item!.id })),
    );

    // The live shell reattaches to its Session: same process, same variables.
    await terminalTab.click();
    await input('printf \'reopened:%s:%s\\n\' "$$" "$CHEF_PANEL"');

    await expect(output).toContainText(`reopened:${shell}:kept`);

    // The restore happens once: going Home afterwards stays Home.
    await window.getByRole("link", { name: "New thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/(\?.*)?$/);

    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, first.id);

    await expect(changesTab).toBeVisible();

    // An explicit route wins over the saved destination.
    await window.evaluate(() => {
      location.hash = "/settings/general";
    });

    await window.reload();

    await expect(window).toHaveURL(/#\/settings\/general$/);

    // After a daemon stop the metadata stays; the shell is honestly gone and a new one starts.
    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(environment);
    bind();

    await expect(window).toHaveURL(new RegExp(`#/threads/${first.id}$`));

    await terminalTab.click();

    await expect(output).toContainText(`same:${shell}:kept`);
    await expect(
      window.getByRole("button", { name: "Open new terminal", exact: true }),
    ).toBeEnabled();

    expect(
      (await snapshot(window)).sessions.find(
        (item): item is TerminalSession => item.kind === "terminal" && item.id === terminal!.id,
      )?.status,
    ).toBe("interrupted");

    await window.getByRole("button", { name: "Open new terminal", exact: true }).click();
    await input('printf \'fresh:%s:%s\\n\' "$$" "${CHEF_PANEL:-unset}"');

    await expect(output).toContainText(/fresh:\d+:unset/);
    await expect(output).not.toContainText(`fresh:${shell}:`);

    await window.getByRole("button", { name: "Stop terminal", exact: true }).click();
  });
});

test("controlled CLI: multiple mentions acquire distinct real worktrees, preserve dirty original checkouts and resume the same conversation", async () => {
  await withDesktop(async (desktop) => {
    const unrelated = spawn("/bin/sleep", ["3600"], { detached: true, stdio: "ignore" });
    const unrelatedExit = once(unrelated, "exit");
    const unrelatedPid = unrelated.pid;

    if (unrelatedPid === undefined) throw new Error("Unrelated native process did not start");

    try {
      const fixture = await installClaudeFixture(desktop.directory);
      const environment = {
        PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
        CHEF_FIXTURE_LOG_FILE: fixture.logFile,
        SHELL: "/bin/sh",
        ENV: "/dev/null",
      };

      const frontend = path.join(desktop.directory, "frontend");
      const backend = path.join(desktop.directory, "backend");
      await commitFixture(frontend);
      await commitFixture(backend);
      await writeFile(path.join(frontend, "README.txt"), "Dirty frontend\n");
      await writeFile(path.join(backend, "untracked.txt"), "Dirty backend\n");
      const originals = [frontend, backend].map((repository) => ({
        repository,
        head: git(repository, "rev-parse", "HEAD"),
        status: git(repository, "status", "--porcelain=v1"),
      }));

      let window = await desktop.launch(environment);
      const selected = await project(window, [frontend, backend]);
      const threadId = await start(
        window,
        selected,
        "Work in @frontend and @backend",
        selected.repositories.map((repository) => repository.id),
      );

      const thread = await finished(window, threadId);

      expect(thread.harnessId).toBe("claude");
      expect(thread.name).toBe("Fixture conversation");
      expect(thread.workspaces).toHaveLength(2);
      expect(new Set(thread.workspaces.map((workspace) => workspace.workspacePath)).size).toBe(2);

      for (const workspace of thread.workspaces) {
        const registered = selected.repositories.find(
          (repository) => repository.id === workspace.repositoryId,
        )!;

        expect(workspace.workspacePath).not.toBe(registered.repositoryPath);
        expect(git(workspace.workspacePath, "rev-parse", "--show-toplevel")).toBe(
          workspace.workspacePath,
        );

        expect(git(workspace.workspacePath, "branch", "--show-current")).toBe(workspace.branch);
        expect(git(workspace.workspacePath, "rev-parse", "HEAD")).toBe(
          git(registered.repositoryPath, "rev-parse", "HEAD"),
        );

        expect(await readFile(path.join(workspace.workspacePath, "README.txt"), "utf8")).toBe(
          "Committed content\n",
        );
      }

      const ambiguous = await request(window, {
        type: "open-terminal",
        threadId,
        cols: 80,
        rows: 24,
      });

      expect(ambiguous.type).toBe("error");

      if (ambiguous.type === "error")
        expect(ambiguous.message).toContain("Choose a Repository workspace");

      const opened = await request(window, {
        type: "open-terminal",
        threadId,
        repositoryId: thread.workspaces[1]!.repositoryId,
        cols: 80,
        rows: 24,
      });

      expect(opened).toMatchObject({ type: "terminal-opened" });

      if (opened.type === "terminal-opened") {
        expect(opened.session.repositoryId).toBe(thread.workspaces[1]!.repositoryId);

        const stopped = await request(window, {
          type: "terminate-terminal",
          sessionId: opened.session.id,
        });

        expect(stopped.type).toBe("terminal-ack");

        expect(
          (await snapshot(window)).sessions.find(
            (session): session is TerminalSession =>
              session.kind === "terminal" && session.id === opened.session.id,
          )?.status,
        ).toBe("interrupted");

        expect(process.kill(unrelatedPid, 0)).toBe(true);
      }

      const before = await events(window, threadId);
      const followUp = await request(window, {
        type: "send-message",
        threadId,
        prompt: "Continue the same conversation",
        repositoryIds: [],
      });

      expect(followUp.type).toBe("conversation-ack");

      const after = await finished(window, threadId);

      expect(after.workspaces).toEqual(thread.workspaces);
      expect(after.id).toBe(thread.id);

      const transcript = await events(window, threadId);

      expect(
        transcript
          .filter((event) => event.type === "message-delta")
          .map((event) => event.text)
          .join(""),
      ).toContain("Fixture resumed reply.");

      expect(transcript.slice(0, before.length)).toEqual(before);

      const log = (await readFile(fixture.logFile, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));

      const turns = log.filter(
        (entry) => entry.kind === "prompt" && !entry.prompt.includes("CHEF_METADATA_REQUEST"),
      );

      expect(turns).toHaveLength(2);
      expect(turns[1].resumed).toBe(true);
      expect(turns[1].sessionId).toBe(turns[0].sessionId);

      const execution = log
        .filter(
          (entry) =>
            entry.kind === "spawn" &&
            entry.arguments.some((value: string) => value.startsWith("--resume=")),
        )
        .at(-1);

      expect(execution.arguments).toContain("--permission-mode");
      expect(execution.arguments).toContain("default");
      expect(execution.arguments.join(" ")).not.toMatch(
        /dangerously-skip|bypassPermissions|acceptEdits/,
      );

      const settingsIndex = execution.arguments.indexOf("--settings");
      const settings = JSON.parse(execution.arguments[settingsIndex + 1]);

      expect(settings.permissions.ask).toEqual(expect.arrayContaining(["Bash", "Edit", "Write"]));

      for (const original of originals)
        expect(settings.permissions.ask).toContain(`Read(/${original.repository}/**)`);

      // The harness runs in the first prepared workspace (the plan follows the mention order),
      // also when resuming; a shell there sees that worktree as its Git root. The other workspaces
      // are additional directories only.
      const first = thread.workspaces.find(
        (workspace) => workspace.repositoryId === selected.repositories[0]!.id,
      )!.workspacePath;

      const others = thread.workspaces
        .map((workspace) => workspace.workspacePath)
        .filter((workspacePath) => workspacePath !== first);

      for (const turn of turns)
        expect({ cwd: turn.cwd, pwd: turn.pwd, gitRoot: turn.gitRoot }).toEqual({
          cwd: first,
          pwd: first,
          gitRoot: first,
        });

      const directoryArguments = execution.arguments.filter(
        (value: string, index: number) => execution.arguments[index - 1] === "--add-dir",
      );

      expect(directoryArguments.sort()).toEqual(others.sort());
      expect(turns[0].prompt).toContain(`"workingDirectory":{"path":${JSON.stringify(first)}`);

      for (const original of originals) {
        expect(git(original.repository, "rev-parse", "HEAD")).toBe(original.head);
        expect(git(original.repository, "status", "--porcelain=v1")).toBe(original.status);
      }

      await window.evaluate((id) => {
        location.hash = `/threads/${id}`;
      }, threadId);

      await expect(window.getByText("Fixture resumed reply.", { exact: false })).toBeVisible();

      const url = window.url();
      await window.reload();

      await expect(window).toHaveURL(url);
      expect(await events(window, threadId)).toEqual(transcript);

      await desktop.close();
      await desktop.stopDaemon();

      expect(process.kill(unrelatedPid, 0)).toBe(true);

      window = await desktop.launch(environment);
      await window.evaluate((id) => {
        location.hash = `/threads/${id}`;
      }, threadId);

      await expect(window.getByRole("heading", { name: thread.name, exact: true })).toBeVisible();
      expect(await events(window, threadId)).toEqual(transcript);
      expect((await snapshot(window)).threads.find((item) => item.id === threadId)).toEqual(thread);
    } finally {
      unrelated.kill("SIGKILL");
      await unrelatedExit;
    }
  });
});

test("controlled CLI: general unmentioned and empty-Project conversations provision no Repository workspace", async () => {
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    const repository = path.join(desktop.directory, "unused");
    await commitFixture(repository);
    const before = git(repository, "for-each-ref", "--format=%(refname) %(objectname)");
    const window = await desktop.launch({
      PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    });

    const populated = await project(window, [repository]);
    const general = await start(
      window,
      populated,
      "fixture:no-repositories Discuss the product",
      [],
    );

    expect((await finished(window, general)).workspaces).toEqual([]);
    expect(await workspaceEntries(desktop.dataDirectory)).toEqual([]);
    expect(git(repository, "for-each-ref", "--format=%(refname) %(objectname)")).toBe(before);

    const empty = await project(window, []);
    const emptyId = await start(window, empty, "Discuss a plan in an empty Project", []);

    expect((await finished(window, emptyId)).workspaces).toEqual([]);
    expect(
      (await events(window, emptyId)).some(
        (event) => event.type === "message-delta" && event.text.includes("Fixture streamed"),
      ),
    ).toBe(true);

    const log = (await readFile(fixture.logFile, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));

    const metadata = log.find(
      (entry) => entry.kind === "prompt" && entry.prompt.includes("fixture:no-repositories"),
    );

    expect(metadata.prompt).toContain(populated.repositories[0]!.repositoryPath);

    // Without any workspace, the harness keeps its own Chef conversation directory: no Git root.
    const generalTurn = log.find(
      (entry) =>
        entry.kind === "prompt" && entry.prompt.includes("User prompt:\nfixture:no-repositories"),
    );

    const conversationDirectory = await realpath(
      path.join(desktop.dataDirectory, "conversations", general),
    );

    expect({ cwd: generalTurn.cwd, pwd: generalTurn.pwd, gitRoot: generalTurn.gitRoot }).toEqual({
      cwd: conversationDirectory,
      pwd: conversationDirectory,
      gitRoot: "none",
    });
  });
});

test("controlled CLI: a single-workspace conversation runs its harness in that worktree, including after a restart", async () => {
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const environment = {
      PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    };

    let window = await desktop.launch(environment);
    const selected = await project(window, [repository]);
    const threadId = await start(window, selected, "Work in @engine", [
      selected.repositories[0]!.id,
    ]);

    const thread = await finished(window, threadId);
    const [workspace] = thread.workspaces;

    expect(thread.workspaces).toHaveLength(1);
    expect(workspace!.workspacePath).not.toBe(await realpath(repository));

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(environment);
    await request(window, {
      type: "send-message",
      threadId,
      prompt: "Continue in the same worktree",
      repositoryIds: [],
    });

    await finished(window, threadId);
    const log = (await readFile(fixture.logFile, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));

    const turns = log.filter(
      (entry) => entry.kind === "prompt" && !entry.prompt.includes("CHEF_METADATA_REQUEST"),
    );

    expect(turns).toHaveLength(2);
    expect(turns[1].resumed).toBe(true);

    for (const turn of turns)
      expect({ cwd: turn.cwd, pwd: turn.pwd, gitRoot: turn.gitRoot }).toEqual({
        cwd: workspace!.workspacePath,
        pwd: workspace!.workspacePath,
        gitRoot: workspace!.workspacePath,
      });

    // The only workspace is the working directory, so no additional directory is passed.
    for (const spawned of log.filter(
      (entry) => entry.kind === "spawn" && entry.arguments.includes("--add-dir"),
    ))
      expect(spawned.arguments).not.toContain(workspace!.workspacePath);
  });
});

for (const failure of [
  "metadata-failure",
  "invalid-metadata",
  "invalid-branch",
  "duplicate-branch",
  "partial-rollback",
] as const) {
  test(`controlled CLI: ${failure} never leaves newly owned Git resources`, async () => {
    await withDesktop(async (desktop) => {
      const fixture = await installClaudeFixture(desktop.directory);
      const first = path.join(desktop.directory, "first");
      const second = path.join(desktop.directory, "second");
      await commitFixture(first);
      await commitFixture(second);
      await writeFile(path.join(first, "README.txt"), "Dirty original\n");
      const before = [first, second].map((repository) => ({
        repository,
        refs: git(repository, "for-each-ref", "--format=%(refname) %(objectname)"),
        worktrees: git(repository, "worktree", "list", "--porcelain"),
        status: git(repository, "status", "--porcelain=v1"),
      }));

      const window = await desktop.launch({
        PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
      });

      const selected = await project(window, [first, second]);
      const ids =
        failure === "partial-rollback"
          ? selected.repositories.map((repository) => repository.id)
          : [selected.repositories[0]!.id];

      const id = await start(window, selected, `fixture:${failure}`, ids);

      expect((await finished(window, id, "failed")).workspaces).toEqual([]);
      expect(await workspaceEntries(desktop.dataDirectory)).toEqual([]);

      for (const original of before) {
        expect(git(original.repository, "for-each-ref", "--format=%(refname) %(objectname)")).toBe(
          original.refs,
        );

        expect(git(original.repository, "worktree", "list", "--porcelain")).toBe(
          original.worktrees,
        );

        expect(git(original.repository, "status", "--porcelain=v1")).toBe(original.status);
      }

      expect(
        (await events(window, id)).filter((event) => event.type === "run-status").at(-1)?.message,
      ).toBeTruthy();
    });
  });
}

test("controlled CLI: checkout conversations preserve dirty/unborn/detached checkouts and distinct conversation identities", async () => {
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    const repository = path.join(desktop.directory, "checkout");
    const unborn = path.join(desktop.directory, "unborn");
    await commitFixture(repository);
    execFileSync("git", ["init", "--initial-branch=unborn", unborn]);
    await writeFile(path.join(repository, "README.txt"), "Dirty checkout\n");
    const refs = git(repository, "for-each-ref", "--format=%(refname) %(objectname)");
    const status = git(repository, "status", "--porcelain=v1");
    const window = await desktop.launch({
      PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
    });

    const selected = await project(window, [repository, unborn]);
    const attached = selected.repositories.find((item) => item.repositoryPath === repository)!;
    const id = await start(window, selected, "Inspect @checkout", [attached.id], "checkout");
    const initial = await finished(window, id);

    expect(initial.workspaces).toEqual([
      { repositoryId: attached.id, branch: "main", workspacePath: repository },
    ]);

    const other = await start(
      window,
      selected,
      "A separate conversation in @checkout",
      [attached.id],
      "checkout",
    );

    await finished(window, other);

    expect(other).not.toBe(id);

    git(repository, "checkout", "--detach");

    expect((await request(window, { type: "refresh-thread", threadId: id })).type).toBe("snapshot");
    expect(
      (await snapshot(window)).threads.find((thread) => thread.id === id)?.workspaces[0]?.branch,
    ).toBeNull();

    const unbornRepository = selected.repositories.find((item) => item.repositoryPath === unborn)!;
    const unbornId = await start(
      window,
      selected,
      "Inspect @unborn",
      [unbornRepository.id],
      "checkout",
    );

    expect((await finished(window, unbornId)).workspaces[0]?.branch).toBe("unborn");
    expect(await workspaceEntries(desktop.dataDirectory)).toEqual([]);
    expect(git(repository, "for-each-ref", "--format=%(refname) %(objectname)")).toBe(refs);
    expect(git(repository, "status", "--porcelain=v1")).toBe(status);
    expect(await readFile(path.join(repository, "README.txt"), "utf8")).toBe("Dirty checkout\n");
  });
});

test("controlled CLI: approvals bind to their run, single-flight is enforced, and restart interrupts pending execution", async () => {
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    const environment = {
      PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    };

    let window = await desktop.launch(environment);
    const selected = await project(window, []);
    const id = await start(window, selected, "fixture:approval", []);
    await finished(window, id, "awaiting-approval");
    const approval = (await events(window, id)).find(
      (event) => event.type === "approval-requested",
    );

    if (!approval || approval.type !== "approval-requested") throw new Error("Expected approval");

    expect(
      (
        await request(window, {
          type: "send-message",
          threadId: id,
          prompt: "Overlapping turn",
          repositoryIds: [],
        })
      ).type,
    ).toBe("error");

    expect(
      (
        await request(window, {
          type: "respond-approval",
          threadId: id,
          approvalId: approval.approvalId,
          decision: "allow",
        })
      ).type,
    ).toBe("conversation-ack");

    await finished(window, id);
    await request(window, {
      type: "send-message",
      threadId: id,
      prompt: "fixture:approval",
      repositoryIds: [],
    });

    await finished(window, id, "awaiting-approval");

    expect(
      (
        await request(window, {
          type: "respond-approval",
          threadId: id,
          approvalId: approval.approvalId,
          decision: "allow",
        })
      ).type,
    ).toBe("error");

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(environment);

    expect(
      (await events(window, id)).filter((event) => event.type === "run-status").at(-1)?.status,
    ).toBe("interrupted");

    expect(
      (
        await request(window, {
          type: "respond-approval",
          threadId: id,
          approvalId: approval.approvalId,
          decision: "allow",
        })
      ).type,
    ).toBe("error");

    await request(window, {
      type: "send-message",
      threadId: id,
      prompt: "Continue after restart",
      repositoryIds: [],
    });

    await finished(window, id);

    expect(
      (await events(window, id))
        .filter((event) => event.type === "message-delta")
        .map((event) => event.text)
        .join(""),
    ).toContain("Fixture resumed reply.");
  });
});

test("controlled CLI: approved delegations through Chef create linked child Runs, and over-limit, forbidden-tool or denied ones never start a process", async () => {
  test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const environment = {
      PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    };

    const window = await desktop.launch(environment);
    const selected = await project(window, [repository]);
    const delegations = [
      { task: "First child fixture:child-wait" },
      { task: "Second child fixture:child-wait", tools: ["Read", "Bash"] },
      { task: "Third child over the limit" },
      { task: "Fourth child with a forbidden tool", tools: ["WebFetch"] },
      { task: "Fifth child the user denies" },
      // An inherited object key must never read as a granted tool.
      { task: "Sixth child with an inherited key", tools: ["constructor"] },
    ];

    const threadId = await start(
      window,
      selected,
      `fixture:delegate=${JSON.stringify(delegations)}`,
      [selected.repositories[0]!.id],
    );

    const log = async () =>
      (await readFile(fixture.logFile, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));

    const approvals = async () =>
      (await events(window, threadId)).filter((event) => event.type === "approval-requested");

    await expect.poll(async () => (await approvals()).length, { timeout: 20000 }).toBe(6);

    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, threadId);

    // The approval shows the delegated task and the tools it would grant before any decision.
    const first = window.getByRole("region", { name: "Agent approval" }).first();

    await expect(first.getByText("Approve a delegated task", { exact: true })).toBeVisible();
    await expect(first.getByText("First child fixture:child-wait", { exact: true })).toBeVisible();
    await expect(
      first.getByText("Tools: Read, Grep, Glob (read-only, the default)", { exact: true }),
    ).toBeVisible();

    const pending = await approvals();
    const spawnsBefore = (await log()).filter((entry) => entry.kind === "spawn").length;

    for (const [index, approval] of pending.entries()) {
      if (approval.type !== "approval-requested") throw new Error("Expected an approval");
      const reply = await request(window, {
        type: "respond-approval",
        threadId,
        approvalId: approval.approvalId,
        decision: index === 4 ? "deny" : "allow",
      });

      expect(reply.type).toBe("conversation-ack");
    }

    // Both approved children are real processes while they work, besides their parent.
    await expect
      .poll(
        async () =>
          (await log()).filter(
            (entry) => entry.kind === "prompt" && entry.prompt.includes("Delegated task:\n"),
          ).length,
      )
      .toBe(2);

    const childPids = (await log())
      .filter((entry) => entry.kind === "prompt" && entry.prompt.includes("Delegated task:\n"))
      .map((entry) => entry.pid);

    for (const pid of childPids) expect(process.kill(pid, 0)).toBe(true);

    const thread = await finished(window, threadId);
    const transcript = await events(window, threadId);
    const parentRunId = transcript.find(
      (event) => event.type === "run-status" && event.status === "preparing",
    )!.runId;

    const started = transcript.filter((event) => event.type === "run-started");

    expect(
      started.map((event) =>
        event.type === "run-started"
          ? { parentRunId: event.parentRunId, task: event.task, tools: event.tools }
          : null,
      ),
    ).toEqual([
      { parentRunId, task: delegations[0]!.task, tools: ["Read", "Grep", "Glob"] },
      { parentRunId, task: delegations[1]!.task, tools: ["Read", "Bash"] },
    ]);

    for (const child of started) {
      const own = transcript.filter((event) => event.runId === child.runId);

      expect(
        own.filter((event) => event.type === "run-status").map((event) => event.status),
      ).toEqual(["running", "completed"]);

      expect(
        own
          .filter((event) => event.type === "message-delta")
          .map((event) => event.text)
          .join(""),
      ).toContain("Child result for");
    }

    // Refusals reach the parent as tool errors, and no further harness process was spawned.
    const results = (await log()).filter((entry) => entry.kind === "delegation-result");

    expect(results.find((entry) => entry.index === 2).text).toContain(
      "refused: At most 2 delegated runs can be active at once.",
    );

    expect(results.find((entry) => entry.index === 3).text).toContain(
      "refused: Delegated runs may only use Read, Grep, Glob, Bash, Edit, Write, each once. Refused: WebFetch.",
    );

    expect(results.find((entry) => entry.index === 4).text).toBe("denied");
    expect(results.find((entry) => entry.index === 5).text).toContain(
      "refused: Delegated runs may only use Read, Grep, Glob, Bash, Edit, Write, each once. Refused: constructor.",
    );

    expect((await log()).filter((entry) => entry.kind === "spawn").length - spawnsBefore).toBe(2);

    // The children worked in the parent's workspace, in fresh sessions of their own.
    const parentTurn = (await log()).find(
      (entry) => entry.kind === "prompt" && entry.prompt.includes("fixture:delegate="),
    );

    for (const entry of (await log()).filter(
      (item) => item.kind === "prompt" && item.prompt.includes("Delegated task:\n"),
    )) {
      expect(entry.cwd).toBe(thread.workspaces[0]!.workspacePath);
      expect(entry.resumed).toBe(false);
      expect(entry.sessionId).not.toBe(parentTurn.sessionId);
    }

    // The tree stays visible and durable after a reload.
    await window.reload();
    const delegated = window.getByRole("region", { name: "Delegated task" });

    await expect(delegated).toHaveCount(2);

    for (const [index, region] of (await delegated.all()).entries()) {
      await expect(region.getByText(delegations[index]!.task, { exact: true })).toBeVisible();
      await expect(region.getByText("Completed", { exact: true })).toBeVisible();
    }

    expect(await events(window, threadId)).toEqual(transcript);
  });
});

test("controlled CLI: stopping a parent stops its delegated children and every process they own, with final statuses visible in the tree", async () => {
  test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const window = await desktop.launch({
      PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
    });

    const selected = await project(window, [repository]);
    const delegations = [
      { task: "First stuck child fixture:child-hang" },
      { task: "Second stuck child fixture:child-hang" },
    ];

    const threadId = await start(
      window,
      selected,
      `fixture:delegate=${JSON.stringify(delegations)}`,
      [selected.repositories[0]!.id],
    );

    await expect
      .poll(
        async () =>
          (await events(window, threadId)).filter((event) => event.type === "approval-requested")
            .length,
        { timeout: 20000 },
      )
      .toBe(2);

    for (const approval of (await events(window, threadId)).filter(
      (event) => event.type === "approval-requested",
    ))
      if (approval.type === "approval-requested")
        await request(window, {
          type: "respond-approval",
          threadId,
          approvalId: approval.approvalId,
          decision: "allow",
        });

    // Both children work, each holding a descendant that ignores SIGTERM and SIGHUP.
    const owned = async () =>
      (await readFile(fixture.pidFile, "utf8"))
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
        .filter((entry) => entry.delegated);

    await expect.poll(async () => (await owned()).length, { timeout: 20000 }).toBe(2);

    const table = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" })
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/).map(Number));

    const tree = new Set<number>((await owned()).flatMap((entry) => [entry.root, entry.child]));
    let grown = true;

    while (grown) {
      grown = false;

      for (const [pid, parent] of table)
        if (tree.has(parent!) && !tree.has(pid!)) {
          tree.add(pid!);
          grown = true;
        }
    }

    expect(tree.size).toBeGreaterThanOrEqual(6);

    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, threadId);

    const delegated = window.getByRole("region", { name: "Delegated task" });

    await expect(delegated).toHaveCount(2);
    await expect(delegated.getByText("Running", { exact: true })).toHaveCount(2);

    // The user stops the parent from the Thread.
    await window.getByRole("button", { name: "Stop agent", exact: true }).click();
    await finished(window, threadId, "cancelled");

    // No process of the tree survives, including the descendants that ignore SIGTERM.
    const alive = execFileSync("ps", ["-axo", "pid=,stat="], { encoding: "utf8" })
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/))
      .filter(([pid, state]) => tree.has(Number(pid)) && !state?.startsWith("Z"));

    expect(alive).toEqual([]);

    // Every Run of the tree ended cancelled, children before their parent, and none stays active.
    const transcript = await events(window, threadId);
    const parentRunId = transcript[0]!.runId;
    const children = transcript
      .filter((event) => event.type === "run-started")
      .map((event) => event.runId);

    expect(children).toHaveLength(2);

    const finalStatus = (runId: string) =>
      transcript.filter((event) => event.type === "run-status" && event.runId === runId).at(-1);

    for (const runId of [...children, parentRunId])
      expect(finalStatus(runId)).toMatchObject({ type: "run-status", status: "cancelled" });

    const order = transcript
      .filter((event) => event.type === "run-status" && event.status === "cancelled")
      .map((event) => event.runId);

    expect(order.at(-1)).toBe(parentRunId);

    await expect(delegated.getByText("Stopped", { exact: true })).toHaveCount(2);
    await expect(window.getByText("Agent stopped", { exact: true })).toBeVisible();

    // Resources are released: a new run starts on the same Thread.
    await request(window, {
      type: "send-message",
      threadId,
      prompt: "Continue after stopping",
      repositoryIds: [],
    });

    await finished(window, threadId);
  });
});

test("controlled CLI: a child crashing while its tree stops never keeps its siblings, their processes or any Run alive", async () => {
  test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const trigger = path.join(desktop.directory, "crash-child-now");
    const window = await desktop.launch({
      PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
    });

    const selected = await project(window, [repository]);
    const delegations = [
      { task: "Stuck sibling fixture:child-hang" },
      { task: `Crashing child fixture:child-fail-on-stop=${trigger}` },
    ];

    const threadId = await start(
      window,
      selected,
      `fixture:delegate=${JSON.stringify(delegations)}`,
      [selected.repositories[0]!.id],
    );

    await expect
      .poll(
        async () =>
          (await events(window, threadId)).filter((event) => event.type === "approval-requested")
            .length,
        { timeout: 20000 },
      )
      .toBe(2);

    for (const approval of await events(window, threadId))
      if (approval.type === "approval-requested")
        await request(window, {
          type: "respond-approval",
          threadId,
          approvalId: approval.approvalId,
          decision: "allow",
        });

    const recorded = async () =>
      (await readFile(fixture.pidFile, "utf8"))
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));

    await expect
      .poll(
        async () => (await recorded()).filter((entry) => entry.delegated || entry.failing).length,
        { timeout: 20000 },
      )
      .toBe(2);

    const sibling = (await recorded()).find((entry) => entry.delegated);
    const crashing = (await recorded()).find((entry) => entry.failing).root;
    const table = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" })
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/).map(Number));

    const tree = new Set<number>([sibling.root, sibling.child]);
    let grown = true;

    while (grown) {
      grown = false;

      for (const [pid, parent] of table)
        if (tree.has(parent!) && !tree.has(pid!)) {
          tree.add(pid!);
          grown = true;
        }
    }

    expect(tree.size).toBeGreaterThanOrEqual(3);

    // The crashing child's CLI exits non-zero as the tree stops.
    await writeFile(trigger, "");

    expect(await request(window, { type: "cancel-run", threadId })).toMatchObject({
      type: "conversation-ack",
    });

    // The sibling and all its descendants, including one ignoring SIGTERM and SIGHUP, are gone.
    const survivors = execFileSync("ps", ["-axo", "pid=,stat="], { encoding: "utf8" })
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/))
      .filter(
        ([pid, state]) =>
          (tree.has(Number(pid)) || Number(pid) === crashing) && !state?.startsWith("Z"),
      );

    expect(survivors).toEqual([]);

    // Every Run reaches exactly one final status; the parent's comes last.
    const transcript = await events(window, threadId);
    const parentRunId = transcript[0]!.runId;
    const final = (runId: string) =>
      transcript.filter(
        (event) =>
          event.type === "run-status" &&
          event.runId === runId &&
          ["completed", "failed", "cancelled", "interrupted"].includes(event.status),
      );

    const [stuck, crashed] = transcript
      .filter((event) => event.type === "run-started")
      .map((event) => event.runId);

    expect(final(stuck!)).toEqual([expect.objectContaining({ status: "cancelled" })]);

    // The crash and the stop race. If the CLI's exit with code 3 lands before the stop, the child
    // may end failed with that error; once the stop is requested it ends cancelled, whether the
    // crash or the stop's kill ended its CLI. A kill is never a failure. Either way it ends exactly
    // once and never blocks its sibling or the parent.
    const crashedFinal = final(crashed!);
    const ended = crashedFinal[0]?.type === "run-status" ? crashedFinal[0] : undefined;

    expect(crashedFinal).toHaveLength(1);
    expect(ended?.status).toMatch(/^(cancelled|failed)$/);
    expect(ended?.message).toMatch(
      ended?.status === "failed" ? /exited with code 3/ : /exited with code 3|terminated by signal/,
    );

    expect(final(parentRunId)).toEqual([expect.objectContaining({ status: "cancelled" })]);
    expect(transcript.at(-1)).toMatchObject({ runId: parentRunId, status: "cancelled" });

    await test.info().attach("crashing-child-final-status", {
      body: JSON.stringify(final(crashed!)[0]),
      contentType: "application/json",
    });

    // The tree, as shown, has nothing running and no approval left to answer.
    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, threadId);

    const delegated = window.getByRole("region", { name: "Delegated task" });

    await expect(delegated).toHaveCount(2);
    await expect(delegated.getByText("Running", { exact: true })).toHaveCount(0);
    await expect(window.getByRole("region", { name: "Agent approval" })).toHaveCount(0);
    await expect(window.getByText("Agent stopped", { exact: true })).toBeVisible();

    // Nothing is left active: the same Thread runs a new delegation to completion.
    await request(window, {
      type: "send-message",
      threadId,
      prompt: `fixture:delegate=${JSON.stringify([{ task: "A fresh child" }])}`,
      repositoryIds: [],
    });

    await expect
      .poll(
        async () =>
          (await events(window, threadId)).filter(
            (event) => event.type === "approval-requested" && event.input.includes("A fresh child"),
          ).length,
        { timeout: 20000 },
      )
      .toBe(1);

    const fresh = (await events(window, threadId)).find(
      (event) => event.type === "approval-requested" && event.input.includes("A fresh child"),
    );

    if (fresh?.type !== "approval-requested") throw new Error("Expected the new delegation");
    await request(window, {
      type: "respond-approval",
      threadId,
      approvalId: fresh.approvalId,
      decision: "allow",
    });

    await finished(window, threadId);

    const after = await events(window, threadId);
    const freshChild = after.filter((event) => event.type === "run-started").at(-1)!.runId;

    expect(
      after.filter((event) => event.type === "run-status" && event.runId === freshChild).at(-1),
    ).toMatchObject({ status: "completed" });
  });
});

/** Approves every pending delegation of a Thread, as the user would from the Thread. */
async function approveDelegations(window: Page, threadId: string, count: number) {
  await expect
    .poll(
      async () =>
        (await events(window, threadId)).filter((event) => event.type === "approval-requested")
          .length,
      { timeout: 20000 },
    )
    .toBe(count);

  for (const approval of await events(window, threadId))
    if (approval.type === "approval-requested")
      await request(window, {
        type: "respond-approval",
        threadId,
        approvalId: approval.approvalId,
        decision: "allow",
      });
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

/**
 * Process start times keyed by PID: the recorded fixture processes and every descendant at the time
 * of the call. A cleanup signals a PID only while it still has the same start time, never a reused
 * PID or a process this test did not start.
 */
function ownedTree(roots: readonly number[]): Map<number, string> {
  const table = execFileSync("ps", ["-axo", "pid=,ppid=,lstart="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => {
      const [pid, parent, ...start] = line.trim().split(/\s+/);

      return { pid: Number(pid), parent: Number(parent), start: start.join(" ") };
    });

  const tree = new Map<number, string>();

  for (const row of table) if (roots.includes(row.pid)) tree.set(row.pid, row.start);
  let grown = true;

  while (grown) {
    grown = false;

    for (const row of table)
      if (tree.has(row.parent) && !tree.has(row.pid)) {
        tree.set(row.pid, row.start);
        grown = true;
      }
  }

  return tree;
}

/** The processes of an owned tree that still run as the same, non-zombie processes. */
function survivors(tree: ReadonlyMap<number, string>): number[] {
  return execFileSync("ps", ["-axo", "pid=,stat=,lstart="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(
      ([pid, state, ...start]) =>
        tree.get(Number(pid)) === start.join(" ") && !state?.startsWith("Z"),
    )
    .map(([pid]) => Number(pid));
}

test("controlled CLI: a Run tree keeps working with the window closed, and reopening shows its history then its live events without a gap or duplicate", async () => {
  test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    // The child streams each phase only once the test releases it (see `fixture:child-gated`).
    const gate = path.join(desktop.directory, "child-gate");
    const environment = {
      PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
      CHEF_FIXTURE_GATE: gate,
    };

    let window = await desktop.launch(environment);
    const selected = await project(window, [repository]);
    const threadId = await start(
      window,
      selected,
      `fixture:delegate=${JSON.stringify([{ task: "Gated child fixture:child-gated" }])}`,
      [selected.repositories[0]!.id],
    );

    await approveDelegations(window, threadId, 1);
    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, threadId);

    const delegated = () => window.getByRole("region", { name: "Delegated task" });

    await expect(delegated().getByText("before-close", { exact: false })).toBeVisible();

    const log = async () =>
      (await readFile(fixture.logFile, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));

    const childPid = (await log()).find(
      (entry) => entry.kind === "prompt" && entry.prompt.includes("Delegated task:\n"),
    ).pid;

    // The window closes; the daemon and the tree keep running. Only then does the child stream
    // again, and the daemon records it with no window attached.
    await desktop.close();
    await writeFile(`${gate}.closed`, "");

    const recordedWhileClosed = () =>
      Number(
        execFileSync(
          "node",
          [
            "--input-type=module",
            "-e",
            `
            import { DatabaseSync } from 'node:sqlite';
            const [filename, threadId] = process.argv.slice(1);
            const db = new DatabaseSync(filename, { readOnly: true });
            const row = db.prepare("SELECT count(*) AS count FROM conversation_events WHERE thread_id = ? AND event LIKE '%while-closed%'").get(threadId);
            db.close();
            process.stdout.write(String(row.count));
          `,
            path.join(desktop.dataDirectory, "chef.sqlite"),
            threadId,
          ],
          { encoding: "utf8" },
        ),
      );

    await expect.poll(recordedWhileClosed).toBe(1);
    expect(alive(childPid)).toBe(true);

    // Reopen mid-run: the history recorded while closed first, then the live events.
    window = await desktop.launch(environment);
    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, threadId);

    await expect(delegated()).toContainText("before-close while-closed");
    await expect(delegated().getByText("Completed", { exact: true })).toHaveCount(0);
    expect(alive(childPid)).toBe(true);

    await writeFile(`${gate}.reopened`, "");

    await expect(delegated().getByText("Completed", { exact: true })).toBeVisible();

    await finished(window, threadId);

    const expected = "before-close while-closed after-reopen gated-done";

    // The child's rendered output is exactly its durable text: no replayed part shows twice.
    await expect(delegated().locator("[data-state='complete']")).toHaveText(expected);
    await expect(window.getByText("Response complete", { exact: true })).toBeVisible();

    const transcript = await events(window, threadId);

    expect(transcript.map((event) => event.sequence)).toEqual(
      transcript.map((_event, index) => index + 1),
    );

    const child = transcript.find((event) => event.type === "run-started")!.runId;

    expect(
      transcript
        .filter((event) => event.runId === child && event.type === "message-delta")
        .map((event) => (event.type === "message-delta" ? event.text : ""))
        .join(""),
    ).toBe(expected);
  });
});

for (const stop of ["SIGTERM", "SIGKILL"] as const) {
  test(`controlled CLI: after a daemon ${stop}, a reopened Run tree shows its stopped Runs as interrupted, never as running`, async () => {
    test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
    await withDesktop(async (desktop) => {
      const fixture = await installClaudeFixture(desktop.directory);
      const repository = path.join(desktop.directory, "engine");
      await commitFixture(repository);
      const environment = {
        PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
        CHEF_FIXTURE_LOG_FILE: fixture.logFile,
        CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      };

      let window = await desktop.launch(environment);
      const selected = await project(window, [repository]);
      const threadId = await start(
        window,
        selected,
        `fixture:delegate=${JSON.stringify([{ task: "Stuck child fixture:child-hang" }])}`,
        [selected.repositories[0]!.id],
      );

      await approveDelegations(window, threadId, 1);

      const owned = async () =>
        (await readFile(fixture.pidFile, "utf8"))
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line))
          .filter((entry) => entry.delegated);

      await expect.poll(async () => (await owned()).length, { timeout: 20000 }).toBe(1);

      // Captured while the tree runs, so cleanup reaches descendants re-parented after a SIGKILL.
      const tree = ownedTree((await owned()).flatMap((entry) => [entry.root, entry.child]));

      expect(tree.size).toBeGreaterThanOrEqual(3);

      await desktop.close();

      try {
        if (stop === "SIGTERM") {
          // An orderly stop ends the tree's processes before the daemon exits.
          await desktop.stopDaemon();

          expect(survivors(tree)).toEqual([]);
        } else {
          const daemon = Number(
            await readFile(path.join(desktop.dataDirectory, "daemon.lock"), "utf8"),
          );

          if (!Number.isSafeInteger(daemon) || daemon <= 1 || daemon === process.pid)
            throw new Error("Invalid fixture daemon PID");

          process.kill(daemon, "SIGKILL");

          await expect.poll(() => alive(daemon)).toBe(false);
        }

        window = await desktop.launch(environment);
        await window.evaluate((id) => {
          location.hash = `/threads/${id}`;
        }, threadId);

        // Neither the parent nor the child is presented as still running.
        const transcript = await events(window, threadId);
        const parent = transcript[0]!.runId;
        const child = transcript.find((event) => event.type === "run-started")!.runId;

        for (const runId of [child, parent]) {
          const statuses = transcript.filter(
            (event) => event.type === "run-status" && event.runId === runId,
          );

          expect(statuses.at(-1)).toMatchObject({ status: "interrupted" });
          expect(
            statuses.filter(
              (event) => event.type === "run-status" && event.status === "interrupted",
            ),
          ).toHaveLength(1);
        }

        const delegated = window.getByRole("region", { name: "Delegated task" });

        await expect(delegated.getByText("Interrupted", { exact: true })).toBeVisible();
        await expect(delegated.getByText("Running", { exact: true })).toHaveCount(0);
        await expect(window.getByText("Agent interrupted", { exact: true })).toBeVisible();

        // The Thread accepts a new Run: nothing remains recorded as active.
        await request(window, {
          type: "send-message",
          threadId,
          prompt: "Continue after the restart",
          repositoryIds: [],
        });

        await finished(window, threadId);
      } finally {
        // A SIGKILL leaves the tree to this test: stop only the processes it captured.
        for (const pid of survivors(tree)) process.kill(pid, "SIGKILL");

        await expect.poll(() => survivors(tree)).toEqual([]);
      }
    });
  });
}

test("controlled CLI: actual process-tree cancellation and bounded durable replay preserve partial output", async () => {
  test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    const window = await desktop.launch({
      PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
    });

    const selected = await project(window, []);
    const id = await start(window, selected, "fixture:wait", []);

    await expect.poll(async () => (await readFile(fixture.pidFile, "utf8")).trim()).not.toBe("");

    const owned = JSON.parse((await readFile(fixture.pidFile, "utf8")).trim().split("\n").at(-1)!);
    const table = execFileSync("ps", ["-axo", "pid=,ppid=,stat="], { encoding: "utf8" })
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/));

    const descendants = new Set<number>([owned.root, owned.child]);
    let expanded = true;

    while (expanded) {
      expanded = false;

      for (const [pid, parent] of table)
        if (descendants.has(Number(parent)) && !descendants.has(Number(pid))) {
          descendants.add(Number(pid));
          expanded = true;
        }
    }

    expect(descendants.size).toBeGreaterThanOrEqual(3);

    const cancellation = await request(window, { type: "cancel-run", threadId: id });

    expect(cancellation.type).toBe("conversation-ack");

    await finished(window, id, "cancelled");
    const remaining = execFileSync("ps", ["-axo", "pid=,stat="], { encoding: "utf8" })
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/));

    expect(
      remaining.filter(([pid, state]) => descendants.has(Number(pid)) && !state?.startsWith("Z")),
    ).toEqual([]);

    expect(
      (await events(window, id))
        .filter((event) => event.type === "message-delta")
        .map((event) => event.text)
        .join(""),
    ).toContain("Fixture waiting for cancellation.");

    await request(window, {
      type: "send-message",
      threadId: id,
      prompt: "fixture:many-deltas",
      repositoryIds: [],
    });

    await finished(window, id);
    const transcript = await events(window, id);

    expect(transcript.length).toBeGreaterThan(300);
    expect(transcript.map((event) => event.sequence)).toEqual(
      transcript.map((_event, index) => index + 1),
    );

    expect(
      transcript
        .filter((event) => event.type === "message-delta")
        .map((event) => event.text)
        .join(""),
    ).not.toContain("Controlled private subagent text");

    const first = await request(window, { type: "conversation", threadId: id });

    if (first.type !== "conversation-state") throw new Error("Expected replay");

    expect(first.events).toHaveLength(128);
    expect(first.cursor).toBeLessThan(first.watermark);
  });
});

test("released historical Thread migration preserves Project, route, Session identity and real terminal history", async () => {
  await withDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "legacy");
    await commitFixture(repository);
    let window = await desktop.launch({ SHELL: "/bin/sh", ENV: "/dev/null" });
    const selected = await project(window, [repository]);
    const registered = selected.repositories[0]!;
    const threadId = randomUUID();
    const sessionId = randomUUID();
    const executionId = randomUUID();
    const workspacePath = path.join(desktop.dataDirectory, "worktrees", threadId);
    await mkdir(path.dirname(workspacePath), { recursive: true });
    git(repository, "worktree", "add", "-b", "legacy/work", workspacePath);
    await desktop.close();
    await desktop.stopDaemon();
    execFileSync("node", [
      "--input-type=module",
      "-e",
      `
      import { DatabaseSync } from 'node:sqlite';
      const [filename, threadId, projectId, repositoryId, workspacePath, sessionId, executionId] = process.argv.slice(1);
      const db = new DatabaseSync(filename);
      db.exec('PRAGMA foreign_keys=OFF; BEGIN; DROP TABLE terminal_events; DROP TABLE sessions; DROP TABLE thread_workspaces; DROP TABLE threads;');
      db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, repository_id TEXT NOT NULL, name TEXT NOT NULL, branch TEXT NOT NULL, workspace_path TEXT NOT NULL UNIQUE, FOREIGN KEY(project_id,repository_id) REFERENCES repositories(project_id,id));');
      db.exec("CREATE TABLE sessions (id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id), kind TEXT NOT NULL, execution_id TEXT NOT NULL, status TEXT NOT NULL, exit_code INTEGER);");
      db.exec('CREATE TABLE terminal_events (session_id TEXT NOT NULL REFERENCES sessions(id), sequence INTEGER NOT NULL, event TEXT NOT NULL, PRIMARY KEY(session_id,sequence));');
      db.prepare('INSERT INTO threads VALUES (?,?,?,?,?,?)').run(threadId,projectId,repositoryId,'Historical terminal','legacy/work',workspacePath);
      db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?,?)').run(sessionId,threadId,'terminal',executionId,'exited',0);
      const history = [{ sessionId, executionId, sequence: 1, type: 'data', data: 'Saved historical terminal output\\r\\n' }, { sessionId, executionId, sequence: 2, type: 'exit', status: 'exited', exitCode: 0 }];
      for (const event of history) db.prepare('INSERT INTO terminal_events VALUES (?,?,?)').run(sessionId,event.sequence,JSON.stringify(event));
      db.exec('COMMIT'); db.close();
    `,
      path.join(desktop.dataDirectory, "chef.sqlite"),
      threadId,
      selected.id,
      registered.id,
      workspacePath,
      sessionId,
      executionId,
    ]);

    window = await desktop.launch({ SHELL: "/bin/sh", ENV: "/dev/null" });
    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, threadId);

    await expect(window).toHaveURL(new RegExp(`#/threads/${threadId}$`));
    await expect(
      window.getByRole("heading", { name: "Historical terminal", exact: true }),
    ).toBeVisible();

    await expect(window.locator(".xterm-accessibility-tree")).toContainText(
      "Saved historical terminal output",
    );

    const current = await snapshot(window);

    expect(current.projects.find((item) => item.id === selected.id)?.repositories).toEqual(
      selected.repositories,
    );

    expect(current.threads).toEqual([
      expect.objectContaining({
        id: threadId,
        projectId: selected.id,
        name: "Historical terminal",
        mode: "worktree",
        harnessId: null,
        workspaces: [{ repositoryId: registered.id, branch: "legacy/work", workspacePath }],
      }),
    ]);

    expect(current.sessions).toEqual([
      {
        id: sessionId,
        threadId,
        repositoryId: registered.id,
        kind: "terminal",
        executionId,
        status: "exited",
        exitCode: 0,
      },
    ]);

    const replay = await request(window, { type: "attach-terminal", sessionId, after: 0 });

    if (replay.type !== "terminal-replay") throw new Error("Expected historical replay");

    expect(replay.replay.events).toHaveLength(2);
    expect(replay.replay.events[0]).toMatchObject({
      executionId,
      type: "data",
      data: "Saved historical terminal output\r\n",
    });

    await window.reload();

    await expect(window.locator(".xterm-accessibility-tree")).toContainText(
      "Saved historical terminal output",
    );

    expect(git(repository, "branch", "--show-current")).toBe("main");
  });
});
