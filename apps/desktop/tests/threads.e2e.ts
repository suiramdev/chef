import { execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  chmod,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

import { expect, test } from "@playwright/test";
import { Schema } from "effect";
import { type Page } from "playwright";

import { withDesktop } from "./desktop-fixture";

function git(repository: string, ...args: string[]): string {
  return execFileSync("git", ["-C", repository, ...args], { encoding: "utf8" }).trim();
}

async function commitFixture(repository: string, content: string): Promise<void> {
  execFileSync("git", ["init", "--initial-branch=main", repository]);
  await writeFile(path.join(repository, "README.txt"), content);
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

async function createProject(window: Page, repositories: string[]): Promise<void> {
  await window.getByRole("button", { name: "Add project", exact: true }).click();
  const drawer = window.getByRole("dialog", { name: "Add project", exact: true });

  for (const repository of repositories) {
    await drawer
      .getByRole("group", { name: "Repository source" })
      .getByRole("button", { name: "Local", exact: true })
      .click();

    await drawer.getByLabel("Repository path").fill(repository);
    await drawer.getByRole("button", { name: "Add", exact: true }).click();
  }

  await drawer.getByLabel("Project name").fill("Product");
  await drawer.getByRole("button", { name: "Create project", exact: true }).click();

  await expect(
    window.getByRole("heading", { name: "Product", exact: true, level: 1 }),
  ).toBeVisible();
}

async function fillThread(window: Page, repository: string, name: string, branch?: string) {
  await window.getByRole("button", { name: "New thread", exact: true }).first().click();
  const drawer = window.getByRole("dialog", { name: "New thread", exact: true });
  await drawer.getByRole("combobox", { name: "Project", exact: true }).click();
  await window.getByRole("option", { name: "Product", exact: true }).click();
  await drawer.getByRole("combobox", { name: "Repository", exact: true }).click();
  await window.getByRole("option", { name: path.basename(repository), exact: true }).click();
  await drawer.getByLabel("Thread name", { exact: true }).fill(name);

  if (branch !== undefined) await drawer.getByLabel("Branch name", { exact: true }).fill(branch);
  else {
    await drawer.getByRole("combobox", { name: "Workspace", exact: true }).click();
    await window.getByRole("option", { name: "Existing checkout", exact: true }).click();

    await expect(drawer.getByLabel("Branch name", { exact: true })).toHaveCount(0);
  }

  return drawer;
}

async function snapshot(window: Page) {
  const response = await window.evaluate(() =>
    globalThis.window.chef.request({ type: "snapshot" }),
  );

  if (response.type !== "snapshot") throw new Error("Expected the daemon snapshot");

  return response.snapshot;
}

async function workspaceEntries(dataDirectory: string): Promise<string[]> {
  try {
    return (await readdir(path.join(dataDirectory, "worktrees"))).sort();
  } catch (error) {
    if (Schema.is(Schema.Struct({ code: Schema.Literal("ENOENT") }))(error)) return [];

    throw error;
  }
}

test("Thread uses the selected Repository's real worktree without changing dirty main, and survives reload and daemon restart", async () => {
  await withDesktop(async (desktop) => {
    const frontend = path.join(desktop.directory, "frontend");
    const backend = path.join(desktop.directory, "backend");
    await commitFixture(frontend, "Frontend committed content\n");
    await commitFixture(backend, "Backend committed content\n");
    await writeFile(path.join(backend, "README.txt"), "Uncommitted main work\n");
    await writeFile(path.join(backend, "local.txt"), "Untracked main work\n");
    const mainHead = git(backend, "rev-parse", "HEAD");
    const mainStatus = git(backend, "status", "--porcelain=v1");
    const frontendWorktrees = git(frontend, "worktree", "list", "--porcelain");
    const frontendBranches = git(
      frontend,
      "for-each-ref",
      "refs/heads",
      "--format=%(refname) %(objectname)",
    );

    let window = await desktop.launch();
    await createProject(window, [frontend, backend]);
    const initial = await snapshot(window);
    const project = initial.projects.find((item) => item.name === "Product");
    const repository = project?.repositories.find((item) => item.repositoryPath === backend);

    if (!project || !repository) throw new Error("The selected Repository must belong to Product");

    const name = "Backend isolated work";
    const branch = "feature/backend-isolated";
    const drawer = await fillThread(window, backend, name, branch);
    await drawer.getByRole("button", { name: "Create thread", exact: true }).click();

    await expect(window.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
    await expect(window).toHaveURL(/#\/threads\/[^/]+$/);

    const threadUrl = window.url();
    const workspace = await window
      .getByRole("term")
      .filter({ hasText: /^Workspace$/ })
      .locator("..")
      .getByRole("definition")
      .innerText();

    const created = await snapshot(window);

    expect(created.threads).toEqual([
      {
        id: threadUrl.split("/").at(-1),
        projectId: project.id,
        repositoryId: repository.id,
        name,
        mode: "worktree",
        branch,
        workspacePath: workspace,
      },
    ]);

    expect(workspace).not.toBe(backend);
    expect(git(workspace, "rev-parse", "--show-toplevel")).toBe(workspace);
    expect(git(workspace, "rev-parse", "--path-format=absolute", "--git-common-dir")).toBe(
      git(backend, "rev-parse", "--path-format=absolute", "--git-common-dir"),
    );

    expect(git(workspace, "branch", "--show-current")).toBe(branch);
    expect(git(workspace, "rev-parse", "HEAD")).toBe(mainHead);
    expect(git(backend, "rev-parse", `refs/heads/${branch}`)).toBe(mainHead);
    expect(await readFile(path.join(workspace, "README.txt"), "utf8")).toBe(
      "Backend committed content\n",
    );

    await writeFile(path.join(workspace, "README.txt"), "Thread-only edit\n");

    const expectAssociation = async () => {
      await expect(window.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();

      for (const [term, value] of [
        ["Project", "Product"],
        ["Repository", "backend"],
        ["Branch", branch],
        ["Workspace", workspace],
      ] as const) {
        await expect(
          window
            .getByRole("term")
            .filter({ hasText: new RegExp(`^${term}$`) })
            .locator("..")
            .getByRole("definition"),
        ).toHaveText(value);
      }

      expect((await snapshot(window)).threads).toEqual(created.threads);
      expect(await readFile(path.join(workspace, "README.txt"), "utf8")).toBe("Thread-only edit\n");
      expect(await readFile(path.join(backend, "README.txt"), "utf8")).toBe(
        "Uncommitted main work\n",
      );

      expect(await readFile(path.join(backend, "local.txt"), "utf8")).toBe("Untracked main work\n");
      expect(git(backend, "branch", "--show-current")).toBe("main");
      expect(git(backend, "rev-parse", "HEAD")).toBe(mainHead);
      expect(git(backend, "status", "--porcelain=v1")).toBe(mainStatus);
      expect(git(frontend, "worktree", "list", "--porcelain")).toBe(frontendWorktrees);
      expect(git(frontend, "for-each-ref", "refs/heads", "--format=%(refname) %(objectname)")).toBe(
        frontendBranches,
      );
    };

    await expectAssociation();
    await window.reload();

    await expect(window).toHaveURL(threadUrl);

    await expectAssociation();
    await desktop.close();
    await desktop.stopDaemon();
    // Recreate the previous released Thread schema to exercise the atomic cutover.
    execFileSync("node", [
      "--input-type=module",
      "-e",
      `
      import { DatabaseSync } from 'node:sqlite';
      const db = new DatabaseSync(process.argv[1]);
      db.exec(\`BEGIN;
        CREATE TABLE legacy_threads (id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
          repository_id TEXT NOT NULL, name TEXT NOT NULL, branch TEXT NOT NULL,
          workspace_path TEXT NOT NULL UNIQUE,
          FOREIGN KEY (project_id, repository_id) REFERENCES repositories(project_id, id));
        INSERT INTO legacy_threads SELECT id, project_id, repository_id, name, branch, workspace_path FROM threads;
        DROP TABLE threads;
        ALTER TABLE legacy_threads RENAME TO threads;
        COMMIT;\`);
      db.close();
    `,
      path.join(desktop.dataDirectory, "chef.sqlite"),
    ]);

    window = await desktop.launch();
    await window.getByRole("link", { name: "Exit settings", exact: true }).click();
    const projectEntry = window
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("button", { name: "Product", exact: true });

    if ((await projectEntry.getAttribute("aria-expanded")) === "false") await projectEntry.click();
    await window.getByRole("link", { name, exact: true }).click();

    await expect(window).toHaveURL(threadUrl);

    await expectAssociation();
  });
});

for (const scenario of [
  {
    name: "duplicate branch",
    branch: "foreign-work",
    committed: true,
    message: /branch.*already|already.*branch/i,
  },
  {
    name: "invalid branch",
    branch: "invalid..branch",
    committed: true,
    message: /valid.*branch|branch.*valid/i,
  },
  { name: "unborn Repository", branch: "feature/first", committed: false, message: /commit/i },
]) {
  test(`${scenario.name} leaves no Thread, worktree or owned branch and preserves foreign resources`, async () => {
    await withDesktop(async (desktop) => {
      const repository = path.join(desktop.directory, "repository");
      const foreignWorkspace = path.join(desktop.directory, "foreign-workspace");

      if (scenario.committed) {
        await commitFixture(repository, "Committed content\n");
        git(repository, "worktree", "add", "-b", "foreign-work", foreignWorkspace);
        await writeFile(path.join(foreignWorkspace, "README.txt"), "Foreign uncommitted work\n");
      } else {
        execFileSync("git", ["init", "--initial-branch=main", repository]);
      }

      const worktrees = git(repository, "worktree", "list", "--porcelain");
      const branches = git(
        repository,
        "for-each-ref",
        "refs/heads",
        "--format=%(refname) %(objectname)",
      );

      let window = await desktop.launch();
      await createProject(window, [repository]);
      const name = `Rejected ${scenario.name}`;
      const drawer = await fillThread(window, repository, name, scenario.branch);
      await drawer.getByRole("button", { name: "Create thread", exact: true }).click();

      await expect(drawer.getByRole("alert")).toContainText(scenario.message);
      await expect(
        drawer.getByRole("button", { name: "Create thread", exact: true }),
      ).toBeEnabled();

      const expectNoPartialWork = async () => {
        expect((await snapshot(window)).threads).toEqual([]);
        expect(await workspaceEntries(desktop.dataDirectory)).toEqual([]);
        expect(git(repository, "worktree", "list", "--porcelain")).toBe(worktrees);
        expect(
          git(repository, "for-each-ref", "refs/heads", "--format=%(refname) %(objectname)"),
        ).toBe(branches);

        if (scenario.committed) {
          expect(await readFile(path.join(foreignWorkspace, "README.txt"), "utf8")).toBe(
            "Foreign uncommitted work\n",
          );
        }
      };

      await expectNoPartialWork();
      await window.reload();

      await expect(window.locator("#main-content")).toHaveAttribute("aria-busy", "false");

      await expectNoPartialWork();
      await desktop.close();
      await desktop.stopDaemon();
      window = await desktop.launch();
      await expectNoPartialWork();

      await expect(window.getByRole("link", { name, exact: true })).toHaveCount(0);
    });
  });
}

for (const dataLocation of ["direct", "symlinked"] as const) {
  test(`real post-checkout failure with ${dataLocation} data directory rolls back the new worktree and branch without deleting foreign work`, async () => {
    test.skip(process.platform === "win32", "Uses an executable POSIX Git hook");
    await withDesktop(
      async (desktop) => {
        const repository = path.join(desktop.directory, "repository");
        const foreignWorkspace = path.join(desktop.directory, "foreign-workspace");
        const hookDirectory = path.join(desktop.directory, "hooks");
        const checkoutMarker = path.join(desktop.directory, "checkout-path");
        await commitFixture(repository, "Committed content\n");
        git(repository, "worktree", "add", "-b", "foreign-work", foreignWorkspace);
        await writeFile(path.join(foreignWorkspace, "README.txt"), "Foreign work must survive\n");
        const worktrees = git(repository, "worktree", "list", "--porcelain");
        const branches = git(
          repository,
          "for-each-ref",
          "refs/heads",
          "--format=%(refname) %(objectname)",
        );

        await mkdir(hookDirectory);
        const hook = path.join(hookDirectory, "post-checkout");
        await writeFile(hook, `#!/bin/sh\npwd -P > '${checkoutMarker}'\nexit 1\n`);
        await chmod(hook, 0o755);
        git(repository, "config", "core.hooksPath", hookDirectory);
        let window = await desktop.launch();
        await createProject(window, [repository]);
        const drawer = await fillThread(
          window,
          repository,
          "Failed checkout",
          "feature/failing-checkout",
        );

        await drawer.getByRole("button", { name: "Create thread", exact: true }).click();

        await expect(drawer.getByRole("alert")).toContainText(/worktree|workspace|checkout/i);
        await expect(
          drawer.getByRole("button", { name: "Create thread", exact: true }),
        ).toBeEnabled();

        // Git reached post-checkout: this is rollback after creation, not a rejected precondition.
        const failedWorkspace = (await readFile(checkoutMarker, "utf8")).trim();

        expect(path.dirname(failedWorkspace)).toBe(
          await realpath(path.join(desktop.dataDirectory, "worktrees")),
        );

        await expect(stat(failedWorkspace)).rejects.toMatchObject({ code: "ENOENT" });

        const expectRollback = async () => {
          expect((await snapshot(window)).threads).toEqual([]);
          expect(await workspaceEntries(desktop.dataDirectory)).toEqual([]);
          expect(git(repository, "worktree", "list", "--porcelain")).toBe(worktrees);
          expect(
            git(repository, "for-each-ref", "refs/heads", "--format=%(refname) %(objectname)"),
          ).toBe(branches);

          expect(await readFile(path.join(foreignWorkspace, "README.txt"), "utf8")).toBe(
            "Foreign work must survive\n",
          );
        };

        await expectRollback();
        await window.reload();

        await expect(window.locator("#main-content")).toHaveAttribute("aria-busy", "false");

        await expectRollback();
        await desktop.close();
        await desktop.stopDaemon();
        window = await desktop.launch();
        await expectRollback();

        await expect(
          window.getByRole("link", { name: "Failed checkout", exact: true }),
        ).toHaveCount(0);
      },
      { symlinkDataDirectory: dataLocation === "symlinked" },
    );
  });
}

test("a dismissed Thread form's late Git completion cannot replace the user's new destination", async () => {
  test.skip(process.platform === "win32", "Uses an executable POSIX Git hook");
  await withDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "repository");
    await commitFixture(repository, "Committed content\n");
    const hookDirectory = path.join(desktop.directory, "hooks");
    await mkdir(hookDirectory);
    const server = createServer();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
      server.address(),
    );

    try {
      const script = path.join(hookDirectory, "wait-for-release.cjs");
      await writeFile(
        script,
        `const http = require("node:http");\nhttp.get("http://127.0.0.1:${address.port}/checkout", response => {\n  response.resume();\n  response.on("end", () => process.exit(response.statusCode === 200 ? 0 : 1));\n}).on("error", () => process.exit(1));\n`,
      );

      const hook = path.join(hookDirectory, "post-checkout");
      await writeFile(hook, `#!/bin/sh\nexec '${process.execPath}' '${script}'\n`);
      await chmod(hook, 0o755);
      git(repository, "config", "core.hooksPath", hookDirectory);
      const window = await desktop.launch();
      await createProject(window, [repository]);
      const name = "Background thread";
      const drawer = await fillThread(window, repository, name, "feature/background");
      const [[, response]] = await Promise.all([
        once(server, "request", { signal: AbortSignal.timeout(10_000) }),
        drawer.getByRole("button", { name: "Create thread", exact: true }).click(),
      ]);

      await window.keyboard.press("Escape");

      await expect(drawer).toBeHidden();

      await window.getByRole("link", { name: "Projects", exact: true }).click();

      await expect(window).toHaveURL(/#\/settings\/projects$/);

      const destination = window.url();

      response.writeHead(200);
      response.end();

      await expect
        .poll(async () => (await snapshot(window)).threads.map((thread) => thread.name))
        .toEqual([name]);

      const state = await snapshot(window);

      await expect(window).toHaveURL(destination);
      expect(state.threads.map((thread) => thread.name)).toEqual([name]);

      await window.getByRole("link", { name: "Exit settings", exact: true }).click();
      const projectEntry = window
        .getByRole("navigation", { name: "Main", exact: true })
        .getByRole("button", { name: "Product", exact: true });

      if ((await projectEntry.getAttribute("aria-expanded")) === "false")
        await projectEntry.click();

      const threadLink = window.getByRole("link", { name, exact: true });
      await threadLink.click();

      await expect(window.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();

      const thread = state.threads[0];

      if (!thread) throw new Error("The completed Thread must be persisted");

      expect(git(thread.workspacePath, "branch", "--show-current")).toBe("feature/background");
      expect(await readFile(path.join(thread.workspacePath, "README.txt"), "utf8")).toBe(
        "Committed content\n",
      );
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});

test("existing checkout preserves dirty files and identity, refreshes real branches and supports full hash history", async () => {
  await withDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "checkout");
    await commitFixture(repository, "Committed content\n");
    await writeFile(path.join(repository, "README.txt"), "Dirty checkout\n");
    await writeFile(path.join(repository, "untracked.txt"), "Untracked checkout\n");
    const originalStatus = git(repository, "status", "--porcelain=v1");
    const originalRefs = git(repository, "for-each-ref", "--format=%(refname) %(objectname)");
    const originalWorktrees = git(repository, "worktree", "list", "--porcelain");
    const alias = path.join(desktop.directory, "checkout-link");
    await symlink(repository, alias, "dir");
    let window = await desktop.launch();
    await createProject(window, [alias]);
    const drawer = await fillThread(window, repository, "Existing work");
    const busyAnnouncement = drawer.getByRole("status").evaluate(
      (element) =>
        new Promise<string>((resolve) => {
          const observer = new MutationObserver(() => {
            if (element.textContent) {
              observer.disconnect();
              resolve(element.textContent);
            }
          });

          observer.observe(element, { childList: true, subtree: true, characterData: true });
        }),
    );

    await drawer.getByRole("button", { name: "Create thread", exact: true }).click();

    expect(await busyAnnouncement).toBe("Opening existing checkout…");

    await expect(window.getByRole("heading", { name: "Existing work", exact: true })).toBeVisible();

    const threadUrl = window.url();
    const initial = await snapshot(window);
    const thread = initial.threads[0];

    if (!thread) throw new Error("Checkout Thread missing");

    expect(thread).toMatchObject({ mode: "checkout", branch: "main", workspacePath: repository });

    const branch = window
      .getByRole("term")
      .filter({ hasText: /^Branch$/ })
      .locator("..")
      .getByRole("definition");

    await expect(branch).toHaveText("main");
    await expect(window.getByText("Existing checkout", { exact: true })).toBeVisible();
    expect(git(repository, "status", "--porcelain=v1")).toBe(originalStatus);
    expect(git(repository, "for-each-ref", "--format=%(refname) %(objectname)")).toBe(originalRefs);
    expect(git(repository, "worktree", "list", "--porcelain")).toBe(originalWorktrees);
    expect(await workspaceEntries(desktop.dataDirectory)).toEqual([]);

    await window.screenshot({
      path: test.info().outputPath("existing-checkout.png"),
      fullPage: true,
    });

    await window
      .getByRole("definition")
      .getByRole("link", { name: "Product", exact: true })
      .click();

    const projectUrl = window.url();
    const reopened = await fillThread(window, repository, "Do not rename existing work");
    await reopened.getByRole("button", { name: "Create thread", exact: true }).click();

    await expect(window).toHaveURL(threadUrl);
    await expect(window.getByRole("heading", { name: "Existing work", exact: true })).toBeVisible();
    expect((await snapshot(window)).threads).toEqual(initial.threads);

    const response = await window.evaluate(async (repositoryPath) => {
      const project = await globalThis.window.chef.request({
        type: "create-project",
        name: "Other product",
        sources: [{ type: "local", path: repositoryPath }],
      });

      if (project.type !== "project-created") throw new Error("Project creation failed");
      const repository = project.snapshot.projects.find((item) => item.id === project.projectId)
        ?.repositories[0];

      if (!repository) throw new Error("Repository missing");
      return globalThis.window.chef.request({
        type: "create-thread",
        mode: "checkout",
        projectId: project.projectId,
        repositoryId: repository.id,
        name: "Other checkout",
      });
    }, repository);

    expect(response.type).toBe("thread-created");
    expect((await snapshot(window)).threads).toHaveLength(2);
    expect((await snapshot(window)).threads.find((item) => item.id === thread.id)?.name).toBe(
      "Existing work",
    );

    git(repository, "switch", "-c", "external-branch");
    await window.getByRole("button", { name: "Refresh", exact: true }).click();

    await expect(branch).toHaveText("external-branch");

    const refreshed = await window.evaluate(
      async (threadId) =>
        Promise.all(
          Array.from({ length: 12 }, () =>
            globalThis.window.chef.request({ type: "refresh-thread", threadId }),
          ),
        ),
      thread.id,
    );

    for (const response of refreshed) {
      expect(response.type).toBe("snapshot");

      if (response.type === "snapshot")
        expect(response.snapshot.threads.find((item) => item.id === thread.id)?.branch).toBe(
          "external-branch",
        );
    }

    await window.reload();

    await expect(window).toHaveURL(threadUrl);
    await expect(branch).toHaveText("external-branch");

    // Exact #9 chain: list → Project → Thread, both directions, and explicit refresh.
    await window.evaluate(() => {
      globalThis.location.hash = "/settings/projects";
    });

    await expect(
      window.getByRole("heading", { name: "Projects", exact: true, level: 1 }),
    ).toBeVisible();

    const listUrl = window.url();
    await window
      .getByRole("link", { name: /Product/ })
      .filter({ hasText: /^Product/ })
      .first()
      .click();

    await expect(window).toHaveURL(projectUrl);

    const navigationDrawer = await fillThread(window, repository, "Existing work");
    await navigationDrawer.getByRole("button", { name: "Create thread", exact: true }).click();

    await expect(window).toHaveURL(threadUrl);

    await window.goBack();

    await expect(window).toHaveURL(projectUrl);

    await window.goBack();

    await expect(window).toHaveURL(listUrl);

    await window.goForward();

    await expect(window).toHaveURL(projectUrl);

    await window.goForward();

    await expect(window).toHaveURL(threadUrl);

    await window.reload();

    await expect(branch).toHaveText("external-branch");

    await window.evaluate(() => {
      globalThis.location.hash = "/threads/%2Fetc%2Fpasswd";
    });

    await expect(
      window.getByRole("heading", { name: "Thread not found", exact: true }),
    ).toBeVisible();

    await window.getByRole("link", { name: "View projects", exact: true }).click();

    await expect(window).toHaveURL(listUrl);

    await window.evaluate((url) => {
      globalThis.location.hash = new URL(url).hash;
    }, threadUrl);

    await expect(branch).toHaveText("external-branch");

    await rename(repository, `${repository}-moved`);
    const unavailable = await window.evaluate(
      async (threadId) =>
        Promise.all(
          Array.from({ length: 4 }, () =>
            globalThis.window.chef.request({ type: "refresh-thread", threadId }),
          ),
        ),
      thread.id,
    );

    expect(unavailable.every((response) => response.type === "error")).toBe(true);

    await window.getByRole("button", { name: "Refresh", exact: true }).click();

    await expect(window.getByRole("alert")).toContainText("checkout is unavailable");
    await expect(branch).toHaveText("Unavailable");
    expect((await snapshot(window)).threads.find((item) => item.id === thread.id)?.branch).toBe(
      "external-branch",
    );

    await rename(`${repository}-moved`, repository);
    await window.getByRole("button", { name: "Refresh", exact: true }).click();

    await expect(branch).toHaveText("external-branch");

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch();
    await window.evaluate((url) => {
      globalThis.location.hash = new URL(url).hash;
    }, threadUrl);

    await expect(window.getByRole("heading", { name: "Existing work", exact: true })).toBeVisible();
    await expect(window.getByText("Existing checkout", { exact: true })).toBeVisible();
    expect((await snapshot(window)).threads.find((item) => item.id === thread.id)).toMatchObject({
      mode: "checkout",
      branch: "external-branch",
      name: "Existing work",
      workspacePath: repository,
    });

    expect(git(repository, "status", "--porcelain=v1")).toBe(originalStatus);
    expect(await readFile(path.join(repository, "README.txt"), "utf8")).toBe("Dirty checkout\n");
    expect(await readFile(path.join(repository, "untracked.txt"), "utf8")).toBe(
      "Untracked checkout\n",
    );
  });
});

for (const state of ["detached", "unborn"] as const) {
  test(`existing checkout opens honest ${state} HEAD without Git mutations`, async () => {
    await withDesktop(async (desktop) => {
      const repository = path.join(desktop.directory, state);

      if (state === "detached") {
        await commitFixture(repository, "Committed content\n");
        git(repository, "checkout", "--detach");
      } else execFileSync("git", ["init", "--initial-branch=unborn-work", repository]);

      await writeFile(path.join(repository, "untracked.txt"), "Keep this\n");
      const refs = git(repository, "for-each-ref", "--format=%(refname) %(objectname)");
      const worktrees = git(repository, "worktree", "list", "--porcelain");
      const status = git(repository, "status", "--porcelain=v1");
      const window = await desktop.launch();
      await createProject(window, [repository]);
      const drawer = await fillThread(window, repository, `${state} work`);
      await drawer.getByRole("button", { name: "Create thread", exact: true }).click();

      await expect(
        window.getByRole("heading", { name: `${state} work`, exact: true }),
      ).toBeVisible();

      const branch = window
        .getByRole("term")
        .filter({ hasText: /^Branch$/ })
        .locator("..")
        .getByRole("definition");

      await expect(branch).toHaveText(state === "detached" ? "Detached HEAD" : "unborn-work");

      await window.reload();

      await expect(branch).toHaveText(state === "detached" ? "Detached HEAD" : "unborn-work");
      expect((await snapshot(window)).threads[0]).toMatchObject({
        mode: "checkout",
        branch: state === "detached" ? null : "unborn-work",
        workspacePath: repository,
      });

      expect(git(repository, "for-each-ref", "--format=%(refname) %(objectname)")).toBe(refs);
      expect(git(repository, "worktree", "list", "--porcelain")).toBe(worktrees);
      expect(git(repository, "status", "--porcelain=v1")).toBe(status);
      expect(await workspaceEntries(desktop.dataDirectory)).toEqual([]);

      await window.screenshot({
        path: test.info().outputPath(`${state}-checkout.png`),
        fullPage: true,
      });
    });
  });
}
