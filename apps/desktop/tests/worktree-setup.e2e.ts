import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withModelDesktop } from "./model-fixture";

const screenshots = process.env.CHEF_E2E_SCREENSHOT_DIR;

const request = (window: Page, command: Command): Promise<Reply> =>
  window.evaluate((value) => globalThis.window.chef.request(value), command);

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected snapshot");

  return reply.snapshot;
}

const setup = `import { existsSync } from "node:fs";
console.log("Installing 12 packages");
const timer = setInterval(() => {
  if (!existsSync("../finish")) return;
  clearInterval(timer);
  console.error("Package sauce was not found");
  process.exitCode = 3;
}, 50);`;

test("a repository's new worktrees get its files and its setup command, and the mission shows both the output and the failure", async () => {
  test.setTimeout(150_000);

  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();
    const capture = async (name: string) => {
      if (screenshots) await desktop.screenshot(path.join(screenshots, `${name}.png`));
    };

    await window.emulateMedia({ reducedMotion: "reduce" });
    await desktop.resize(1280, 860);

    const checkout = path.join(desktop.directory, "pantry");
    const git = (...args: string[]) => execFileSync("git", ["-C", checkout, ...args]);

    await mkdir(checkout);
    git("init", "--initial-branch=main");
    await writeFile(path.join(checkout, ".gitignore"), ".env\n");
    await writeFile(path.join(checkout, "setup.mjs"), setup);
    git("add", ".");
    git("-c", "user.name=Chef", "-c", "user.email=chef@example.invalid", "commit", "-m", "Initial");

    await writeFile(path.join(checkout, ".env"), "SAUCE=tomato");

    const created = await request(window, {
      type: "create-project",
      name: "Pantry",
      sources: [{ type: "local", path: checkout }],
    });

    if (created.type !== "project-created") throw new Error("Expected a project");

    await window.evaluate((id) => {
      location.hash = `/settings/projects/${id}`;
    }, created.projectId);

    const form = window.getByRole("form", { name: "New worktrees of pantry", exact: true });
    const save = form.getByRole("button", { name: "Save", exact: true });

    await form.getByLabel("Files to copy", { exact: true }).fill("../secrets");
    await save.click();

    await expect(form.getByRole("alert")).toHaveText("../secrets leaves the repository.");

    await form.getByLabel("Files to copy", { exact: true }).fill(".env\n");
    await form.getByLabel("Setup command", { exact: true }).fill("node setup.mjs");
    await save.click();

    await expect(form.getByRole("alert")).toHaveCount(0);
    await expect(save).toBeDisabled();
    await expect
      .poll(async () => (await snapshot(window)).projects[0]?.repositories[0]?.worktreeSetup)
      .toEqual({ files: [".env"], command: "node setup.mjs" });

    await form.scrollIntoViewIfNeeded();
    await capture("worktree-settings");

    await window.evaluate(() => {
      location.hash = "/";
    });

    const start = async () => {
      await window.getByRole("combobox", { name: "Prompt", exact: true }).fill("Cook the sauce.");
      await window.getByRole("button", { name: "Start mission", exact: true }).click();

      await expect(window).toHaveURL(/#\/missions\/[0-9a-f-]+$/);

      const missionId = new URL(window.url()).hash.split("/").at(-1)!;

      await expect(window.getByText("Setting up pantry").first()).toBeVisible();

      const workspace = (await snapshot(window)).missions.find(({ id }) => id === missionId)
        ?.workspaces[0]?.workspacePath;

      if (!workspace) throw new Error("Expected a worktree");

      return workspace;
    };

    const workspace = await start();

    expect(await readFile(path.join(workspace, ".env"), "utf8")).toBe("SAUCE=tomato");

    await expect(window.getByText("Installing 12 packages").first()).toBeVisible();

    await capture("worktree-setup-running");
    await writeFile(path.join(workspace, "..", "finish"), "");

    await expect(
      window.getByText("The setup command failed with exit code 3.").first(),
    ).toBeVisible();

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/, visible: true }),
    ).toBeVisible();

    await capture("worktree-setup-failed");

    expect(JSON.stringify(fixture.server.requests)).toContain("Package sauce was not found");

    await window.evaluate(() => {
      location.hash = "/";
    });

    await start();
    await window.getByRole("button", { name: "Stop agent", exact: true }).click();

    await expect(
      window
        .getByRole("status")
        .filter({ hasText: /stopped/i, visible: true })
        .first(),
    ).toBeVisible();
  });
});
