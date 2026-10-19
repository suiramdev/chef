import { execFileSync } from "node:child_process";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshotOf(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected snapshot");
  return reply.snapshot;
}

test("drafts stay separate, survive a restart, and launch a thread that keeps the prompt and its mentions", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));
    const repository = path.join(desktop.directory, "projects", "kitchen");
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", repository, ...args], {
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
          ),
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_SYSTEM: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
        },
      });

    await mkdir(path.join(repository, "src"), { recursive: true });
    git("init", "--initial-branch=main");
    await writeFile(path.join(repository, "src", "recipe.ts"), "export const salt = 1;\n");
    git("add", ".");
    git(
      "-c",
      "user.name=Chef test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      "Fixture",
    );

    const environment = {
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    };

    let window = await desktop.launch(environment);

    await window.emulateMedia({ reducedMotion: "reduce" });
    const created = await request(window, {
      type: "create-project",
      name: "Kitchen",
      sources: [{ type: "local", path: repository }],
    });

    if (created.type !== "project-created") throw new Error("Expected a Project");
    const project = created.snapshot.projects.find((item) => item.id === created.projectId);
    const kitchen = project?.repositories[0];

    if (!kitchen) throw new Error("Expected a repository");

    await window.getByRole("link", { name: "Drafts", exact: true }).click();

    await expect(window.getByRole("heading", { name: "Drafts", level: 1 })).toBeVisible();
    await expect(window.getByText("No drafts yet")).toBeVisible();

    await window.getByRole("button", { name: "New draft", exact: true }).click();
    const editor = () => window.getByRole("complementary", { name: "Draft", exact: true });
    const title = () => editor().getByLabel("Title · Kitchen", { exact: true });

    await expect(title()).toBeFocused();

    await title().fill("Salt reduction");
    await editor().getByLabel("Prompt", { exact: true }).fill("Use less salt everywhere");

    await expect(editor().getByText(/^Saved · edited/)).toBeVisible();

    const plating = "Plate @recipe.ts nicely";
    const second = await request(window, {
      type: "create-draft",
      projectId: created.projectId,
      title: "Plating",
      prompt: plating,
      mentions: [
        {
          start: 6,
          end: 16,
          target: { type: "file", repositoryId: kitchen.id, path: "src/recipe.ts" },
        },
      ],
    });

    if (second.type !== "draft-created") throw new Error("Expected a draft");
    const list = () => window.getByRole("region", { name: /^Kitchen/ });
    const row = (name: string) => list().getByRole("button", { name: new RegExp(`^${name}`) });

    await expect(row("Salt reduction")).toBeVisible();
    await expect(row("Plating")).toBeVisible();

    await row("Plating").click();

    await expect(title()).toHaveValue("Plating");
    await expect(editor().locator('[data-slot="composer-mention"]')).toContainText("recipe.ts");

    await row("Salt reduction").click();

    await expect(title()).toHaveValue("Salt reduction");
    await expect(editor().getByLabel("Prompt", { exact: true })).toHaveText(
      "Use less salt everywhere",
    );

    await expect(editor().locator('[data-slot="composer-mention"]')).toHaveCount(0);

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(environment);
    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.getByRole("link", { name: "Drafts", exact: true }).click();

    await expect(row("Salt reduction")).toBeVisible();
    await expect(row("Plating")).toBeVisible();

    await row("Plating").click();
    await editor().getByRole("button", { name: "Launch in a new thread", exact: true }).click();

    const form = window.getByRole("form", { name: "New thread", exact: true });

    await expect(form.getByLabel("Prompt", { exact: true })).toContainText("Plate");
    await expect(form.locator('[data-slot="composer-mention"]')).toContainText("recipe.ts");

    const harness = form.getByRole("button", { name: /^Model: / });

    await expect(harness).toHaveAccessibleName(/^Model: Claude/);

    await harness.click();
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
    await picker.getByRole("button", { name: /^Claude/ }).click();
    await picker.getByRole("option", { name: "Default (Fixture Opus)", exact: true }).click();
    await form.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window).toHaveURL(/#\/threads\//);

    const message = window.getByRole("article", { name: "You message", exact: true });

    await expect(message).toContainText("Plate");
    await expect(message.locator('[data-slot="composer-mention"]')).toContainText("recipe.ts");

    const threadId = window.url().split("/threads/")[1]!;
    const launched = (await snapshotOf(window)).drafts.find((item) => item.id === second.draftId);

    expect(launched?.launchedThreadId).toBe(threadId);

    await window.getByRole("link", { name: "Drafts", exact: true }).click();
    const launchedToggle = list().getByRole("button", { name: "Launched 1", exact: true });

    await expect(row("Plating")).toHaveCount(0);
    await expect(launchedToggle).toHaveAttribute("aria-expanded", "false");

    await launchedToggle.click();
    await row("Plating").click();
    await editor()
      .getByRole("link", { name: /^Open “/ })
      .click();

    await expect(window).toHaveURL(new RegExp(`#/threads/${threadId}$`));

    await window.getByRole("link", { name: "Drafts", exact: true }).click();
    await row("Salt reduction").click();
    await editor()
      .getByRole("button", { name: "Delete draft Salt reduction", exact: true })
      .click();

    await window
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete", exact: true })
      .click();

    await expect(row("Salt reduction")).toHaveCount(0);
    await expect.poll(async () => (await snapshotOf(window)).drafts.length).toBe(1);

    await expect
      .poll(async () =>
        (await snapshotOf(window)).activity.some((entry) => entry.threadId === threadId),
      )
      .toBe(false);

    await request(window, { type: "set-thread-archived", threadId, archived: true });
    await request(window, { type: "prune-archived-threads", olderThanHours: 0 });
    const pruned = (await snapshotOf(window)).drafts.find((item) => item.id === second.draftId);

    expect(pruned?.launchedThreadId).toBeNull();
    expect(pruned?.launchedAt).not.toBeNull();

    await request(window, { type: "delete-project", projectId: created.projectId });

    expect((await snapshotOf(window)).drafts).toEqual([]);
  });
});
