import { execFileSync } from "node:child_process";
import { access, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";

function git(repository: string, ...args: string[]) {
  return execFileSync("git", ["-C", repository, ...args], {
    encoding: "utf8",
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  }).trim();
}

async function commitFixture(repository: string) {
  await mkdir(repository, { recursive: true });
  git(repository, "init", "--initial-branch=main");
  await writeFile(path.join(repository, "README.txt"), "Committed content\n");
  git(repository, "add", "README.txt");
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
    "Fixture",
  );
}

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected snapshot");

  return reply.snapshot;
}

const exists = (target: string) =>
  access(target).then(
    () => true,
    () => false,
  );

async function openProject(window: Page, projectId: string) {
  await window.evaluate((id) => {
    location.hash = `/settings/projects/${id}`;
  }, projectId);
}

function descendants(roots: readonly number[]): Set<number> {
  const table = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));

  const tree = new Set(roots);
  let grown = true;

  while (grown) {
    grown = false;

    for (const [pid, parent] of table)
      if (tree.has(parent!) && !tree.has(pid!)) {
        tree.add(pid!);
        grown = true;
      }
  }

  return tree;
}

function running(tree: ReadonlySet<number>): number[] {
  return execFileSync("ps", ["-axo", "pid=,stat="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(([pid, state]) => tree.has(Number(pid)) && !state?.startsWith("Z"))
    .map(([pid]) => Number(pid));
}

const trashed = (dataDirectory: string) =>
  readdir(path.join(dataDirectory, "worktrees", ".trash")).then(
    (entries) => entries.length,
    () => 0,
  );

async function sidebarProjects(window: Page) {
  await window.evaluate(() => {
    location.hash = "/";
  });

  return window.getByRole("navigation", { name: "Main", exact: true });
}

test("Project keeps its threads while its repository moves to another checkout, gets an image and is archived then restored", async () => {
  await withDesktop(async (desktop) => {
    const source = path.join(desktop.directory, "source");
    const clone = path.join(desktop.directory, "app-clone");
    const local = path.join(desktop.directory, "app-local");
    const other = path.join(desktop.directory, "other");
    await commitFixture(source);

    for (const checkout of [clone, local, other])
      execFileSync("git", ["clone", "--quiet", source, checkout]);

    git(clone, "remote", "set-url", "origin", "https://example.invalid/team/app.git");
    git(local, "remote", "set-url", "origin", "git@example.invalid:team/app.git");
    git(other, "remote", "set-url", "origin", "https://example.invalid/team/other.git");

    let window = await desktop.launch();
    const created = await request(window, {
      type: "create-project",
      name: "Product",
      sources: [{ type: "local", path: clone }],
    });

    if (created.type !== "project-created") throw new Error("Expected Project creation");
    const projectId = created.projectId;
    const repositoryId = created.snapshot.projects[0]!.repositories[0]!.id;
    await openProject(window, projectId);

    await window.getByRole("button", { name: "Change location of app-clone", exact: true }).click();
    const relocate = window.getByRole("dialog", { name: "Change location of app-clone" });
    const pathInput = relocate.getByLabel("Repository path");

    await expect(pathInput).toHaveValue(clone);

    await pathInput.fill(other);
    await relocate.getByRole("button", { name: "Save location", exact: true }).click();

    await expect(relocate.getByText(/Add it as a new repository instead/)).toBeVisible();
    await expect(pathInput).toBeFocused();

    await pathInput.fill(local);
    await relocate.getByRole("button", { name: "Save location", exact: true }).click();

    await expect(relocate).toBeHidden();

    const repositories = window.getByRole("list", { name: "Project repositories" });

    await expect(repositories.getByText(local, { exact: true })).toBeVisible();
    await expect(repositories.getByText(clone, { exact: true })).toBeHidden();
    expect((await snapshot(window)).projects[0]!.repositories).toMatchObject([
      { id: repositoryId, name: "app-clone", repositoryPath: local },
    ]);

    const png = await window.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 40;
      canvas.height = 20;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#c2410c";
      context.fillRect(0, 0, 40, 20);

      return canvas.toDataURL("image/png").split(",")[1]!;
    });

    await window.getByRole("button", { name: "Edit project", exact: true }).click();
    const edit = window.getByRole("dialog", { name: "Edit project", exact: true });
    await edit.getByLabel("Image", { exact: true }).setInputFiles({
      name: "logo.png",
      mimeType: "image/png",
      buffer: Buffer.from(png, "base64"),
    });

    await expect(edit.getByRole("button", { name: "Change image", exact: true })).toBeVisible();

    await edit.getByRole("button", { name: "Save changes", exact: true }).click();

    await expect(edit).toBeHidden();

    await desktop.close();
    window = await desktop.launch();
    await openProject(window, projectId);

    await expect(window.locator("header img")).toHaveAttribute("src", /^data:image\/webp;base64,/);

    await expect(
      window.getByRole("list", { name: "Project repositories" }).getByText(local, { exact: true }),
    ).toBeVisible();

    await window.getByRole("button", { name: "More actions for Product", exact: true }).click();
    await window.getByRole("menuitem", { name: "Archive project", exact: true }).click();
    await window
      .getByRole("alertdialog", { name: "Archive “Product”?" })
      .getByRole("button", { name: "Archive", exact: true })
      .click();

    await expect(window.getByText("Archived", { exact: true })).toBeVisible();
    await expect(window.getByRole("link", { name: "New thread", exact: true })).toHaveCount(0);

    await expect(
      (await sidebarProjects(window)).getByRole("button", { name: "Product", exact: true }),
    ).toHaveCount(0);

    await window.evaluate(() => {
      location.hash = "/settings/projects";
    });

    await expect(window.getByRole("list", { name: "Projects", exact: true })).toHaveCount(0);

    await window
      .getByRole("list", { name: "Archived projects", exact: true })
      .getByRole("link", { name: "Product", exact: true })
      .click();

    await window.getByRole("button", { name: "Restore", exact: true }).click();

    await expect(window.getByText("Archived", { exact: true })).toBeHidden();
    await expect(
      (await sidebarProjects(window)).getByRole("button", { name: "Product", exact: true }),
    ).toBeVisible();
  });
});

test("deleting a Project after typing its name removes its threads and Chef worktrees but keeps branches and checkouts", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    await symlink(
      execFileSync("which", ["git"], { encoding: "utf8" }).trim(),
      path.join(fixture.binDirectory, "git"),
    );

    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const window = await desktop.launch({
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
    });

    const created = await request(window, {
      type: "create-project",
      name: "Product",
      sources: [{ type: "local", path: repository }],
    });

    if (created.type !== "project-created") throw new Error("Expected Project creation");
    const selected = created.snapshot.projects.find((item) => item.id === created.projectId)!;
    const repositoryId = selected.repositories[0]!.id;
    const account = created.snapshot.agentAccounts.find(
      (item) => item.harnessId === "claude" && item.configDirectory === null,
    )!;

    const prompt = "@engine Review the selected code";
    const started = await request(window, {
      type: "start-conversation",
      projectId: selected.id,
      agentAccountId: account.id,
      mode: "worktree",
      prompt,
      context: {
        mentions: [{ start: 0, end: 7, target: { type: "repository", repositoryId } }],
        attachmentIds: [],
      },
      model: null,
      effort: null,
      fastMode: false,
      approvalMode: "ask",
    });

    if (started.type !== "conversation-started") throw new Error("Expected conversation start");

    await expect
      .poll(
        async () => {
          const current = await snapshot(window);

          return (
            !current.activity.some((entry) => entry.threadId === started.threadId) &&
            (current.threads.find((thread) => thread.id === started.threadId)?.workspaces.length ??
              0)
          );
        },
        { timeout: 20000 },
      )
      .toBe(1);

    const [workspace] = (await snapshot(window)).threads.find(
      (thread) => thread.id === started.threadId,
    )!.workspaces;

    expect(await exists(workspace!.workspacePath)).toBe(true);

    await writeFile(path.join(workspace!.workspacePath, "draft.txt"), "Uncommitted\n");
    await openProject(window, selected.id);
    await window.getByRole("button", { name: "More actions for Product", exact: true }).click();
    await window.getByRole("menuitem", { name: "Delete project…", exact: true }).click();
    const dialog = window.getByRole("alertdialog", { name: "Delete “Product”?" });

    await expect(dialog.getByText(/1 thread from Chef/)).toBeVisible();
    await expect(dialog.getByText(/1 worktree it created/)).toBeVisible();

    const remove = dialog.getByRole("button", { name: "Delete project", exact: true });

    await expect(remove).toBeDisabled();

    await dialog.getByLabel("Type “Product” to confirm").fill("product");

    await expect(remove).toBeDisabled();

    await dialog.getByLabel("Type “Product” to confirm").fill("Product");
    await remove.click();

    await expect(window).toHaveURL(/#\/settings\/projects$/);

    const after = await snapshot(window);

    expect(after.projects).toEqual([]);
    expect(after.threads).toEqual([]);
    expect(await exists(workspace!.workspacePath)).toBe(false);
    expect(await exists(path.join(repository, "README.txt"))).toBe(true);
    expect(git(repository, "branch", "--list", workspace!.branch!)).not.toBe("");

    await expect.poll(() => trashed(desktop.dataDirectory)).toBe(0);
    await expect
      .poll(() => git(repository, "worktree", "list", "--porcelain"))
      .not.toContain(workspace!.workspacePath);
  });
});

test("deleting a Project stops its running agent and terminal, then removes their worktree in the background", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const window = await desktop.launch({
      PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      SHELL: "/bin/sh",
      ENV: "/dev/null",
    });

    const created = await request(window, {
      type: "create-project",
      name: "Product",
      sources: [{ type: "local", path: repository }],
    });

    if (created.type !== "project-created") throw new Error("Expected Project creation");
    const selected = created.snapshot.projects.find((item) => item.id === created.projectId)!;
    const repositoryId = selected.repositories[0]!.id;
    const account = created.snapshot.agentAccounts.find(
      (item) => item.harnessId === "claude" && item.configDirectory === null,
    )!;

    const started = await request(window, {
      type: "start-conversation",
      projectId: selected.id,
      agentAccountId: account.id,
      mode: "worktree",
      prompt: "@engine fixture:wait",
      context: {
        mentions: [{ start: 0, end: 7, target: { type: "repository", repositoryId } }],
        attachmentIds: [],
      },
      model: null,
      effort: null,
      fastMode: false,
      approvalMode: "ask",
    });

    if (started.type !== "conversation-started") throw new Error("Expected conversation start");

    await expect.poll(async () => (await readFile(fixture.pidFile, "utf8")).trim()).not.toBe("");

    const agent = JSON.parse((await readFile(fixture.pidFile, "utf8")).trim().split("\n").at(-1)!);
    const [workspace] = (await snapshot(window)).threads.find(
      (thread) => thread.id === started.threadId,
    )!.workspaces;

    const opened = await request(window, {
      type: "open-terminal",
      threadId: started.threadId,
      cols: 80,
      rows: 24,
    });

    if (opened.type !== "terminal-opened") throw new Error("Expected terminal");
    const shellPidFile = path.join(desktop.directory, "shell.pid");
    await request(window, {
      type: "terminal-input",
      sessionId: opened.session.id,
      data: `echo $$ > '${shellPidFile}'\r`,
    });

    await expect.poll(() => readFile(shellPidFile, "utf8").catch(() => "")).toMatch(/^\d+\n$/);

    const owned = descendants([
      agent.root,
      agent.child,
      Number(await readFile(shellPidFile, "utf8")),
    ]);

    expect(running(owned).length).toBeGreaterThanOrEqual(4);

    await openProject(window, selected.id);
    await window.getByRole("button", { name: "More actions for Product", exact: true }).click();
    await window.getByRole("menuitem", { name: "Delete project…", exact: true }).click();
    const dialog = window.getByRole("alertdialog", { name: "Delete “Product”?" });

    await expect(
      dialog.getByText(/Chef first stops the agents and terminals running in 1 thread\./),
    ).toBeVisible();

    await dialog.getByLabel("Type “Product” to confirm").fill("Product");
    await dialog.getByRole("button", { name: "Delete project", exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(window).toHaveURL(/#\/settings\/projects$/);

    const after = await snapshot(window);

    expect(after.projects).toEqual([]);
    expect(after.threads).toEqual([]);
    expect(after.sessions).toEqual([]);
    expect(after.activity).toEqual([]);
    expect(running(owned)).toEqual([]);
    expect(await exists(workspace!.workspacePath)).toBe(false);

    await expect.poll(() => trashed(desktop.dataDirectory)).toBe(0);
    await expect
      .poll(() => git(repository, "worktree", "list", "--porcelain"))
      .not.toContain(workspace!.workspacePath);

    expect(git(repository, "branch", "--list", workspace!.branch!)).not.toBe("");
  });
});
