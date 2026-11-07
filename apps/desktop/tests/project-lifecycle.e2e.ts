import { execFileSync } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import { withPiDesktop } from "./pi-fixture";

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

async function sidebarProjects(window: Page) {
  await window.evaluate(() => {
    location.hash = "/";
  });

  return window.getByRole("navigation", { name: "Main", exact: true });
}

test("Project keeps its missions while its repository moves to another checkout, gets an image and is archived then restored", async () => {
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
    await expect(window.getByRole("link", { name: "New mission", exact: true })).toHaveCount(0);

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

test("deleting a Project after typing its name removes its missions and Chef worktrees but keeps branches and checkouts", async () => {
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const { window, account } = await pi.launch();

    const created = await request(window, {
      type: "create-project",
      name: "Product",
      sources: [{ type: "local", path: repository }],
    });

    if (created.type !== "project-created") throw new Error("Expected Project creation");
    const selected = created.snapshot.projects.find((item) => item.id === created.projectId)!;
    const repositoryId = selected.repositories[0]!.id;

    const prompt = "@engine Review the selected code";
    const started = await request(window, {
      type: "start-mission",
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
      approvalMode: "ask",
    });

    if (started.type !== "mission-started") throw new Error("Expected thread start");

    await expect
      .poll(
        async () => {
          const current = await snapshot(window);

          return (
            !current.activity.some((entry) => entry.missionId === started.missionId) &&
            (current.missions.find((mission) => mission.id === started.missionId)?.workspaces
              .length ??
              0)
          );
        },
        { timeout: 20000 },
      )
      .toBe(1);

    const [workspace] = (await snapshot(window)).missions.find(
      (mission) => mission.id === started.missionId,
    )!.workspaces;

    expect(await exists(workspace!.workspacePath)).toBe(true);

    await writeFile(path.join(workspace!.workspacePath, "draft.txt"), "Uncommitted\n");
    await openProject(window, selected.id);
    await window.getByRole("button", { name: "More actions for Product", exact: true }).click();
    await window.getByRole("menuitem", { name: "Delete project…", exact: true }).click();
    const dialog = window.getByRole("alertdialog", { name: "Delete “Product”?" });

    await expect(dialog.getByText(/1 mission from Chef/)).toBeVisible();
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
    expect(after.missions).toEqual([]);
    expect(await exists(workspace!.workspacePath)).toBe(false);
    expect(await exists(path.join(repository, "README.txt"))).toBe(true);
    expect(git(repository, "branch", "--list", workspace!.branch!)).not.toBe("");
    expect(git(repository, "worktree", "list", "--porcelain")).not.toContain(
      workspace!.workspacePath,
    );
  });
});

test("opting out skips the project archive confirmation until Settings re-enables the prompt", async () => {
  await withDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "app");
    await commitFixture(repository);

    const window = await desktop.launch();
    const created = await request(window, {
      type: "create-project",
      name: "Product",
      sources: [{ type: "local", path: repository }],
    });

    if (created.type !== "project-created") throw new Error("Expected Project creation");
    const projectId = created.projectId;
    const project = async () =>
      (await snapshot(window)).projects.find((item) => item.id === projectId)!;

    await openProject(window, projectId);

    const moreActions = window.getByRole("button", {
      name: "More actions for Product",
      exact: true,
    });

    const archiveItem = window.getByRole("menuitem", { name: "Archive project", exact: true });
    const archivedBadge = window.getByText("Archived", { exact: true });
    const undo = window.getByRole("button", { name: "Undo", exact: true });

    await moreActions.click();
    await archiveItem.click();

    const confirm = window.getByRole("alertdialog", { name: "Archive “Product”?" });

    await confirm.getByRole("checkbox", { name: "Don’t ask again", exact: true }).click();
    await confirm.getByRole("button", { name: "Archive", exact: true }).click();

    await expect(archivedBadge).toBeVisible();
    await expect.poll(async () => (await project()).archivedAt).not.toBeNull();

    await undo.click();

    await expect(archivedBadge).toBeHidden();
    await expect.poll(async () => (await project()).archivedAt).toBeNull();

    await moreActions.click();
    await archiveItem.click();

    await expect(window.getByRole("alertdialog")).toHaveCount(0);
    await expect(archivedBadge).toBeVisible();
    await expect(window.getByText("Product archived", { exact: true })).toBeVisible();
    await expect.poll(async () => (await project()).archivedAt).not.toBeNull();

    await undo.click();

    await expect(archivedBadge).toBeHidden();
    await expect.poll(async () => (await project()).archivedAt).toBeNull();

    await window.evaluate(() => {
      location.hash = "/settings/general";
    });

    const toggle = window.getByRole("switch", {
      name: "Confirm archiving a project",
      exact: true,
    });

    await expect(toggle).not.toBeChecked();

    await toggle.click();

    await expect(toggle).toBeChecked();

    await openProject(window, projectId);
    await moreActions.click();
    await archiveItem.click();

    await expect(window.getByRole("alertdialog", { name: "Archive “Product”?" })).toBeVisible();
  });
});
