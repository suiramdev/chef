import { execFileSync } from "node:child_process";
import { readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";

const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("Rephrase rewrites the prompt with its image and mentions, can be stopped and undone, and follows Settings", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX executable PATH");
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const git = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(git, path.join(fixture.binDirectory, "git"));
    const repository = path.join(desktop.directory, "frontend");
    execFileSync(git, ["init", "--initial-branch=main", repository]);
    const gate = path.join(desktop.directory, "rephrase-gate");

    const window = await desktop.launch({
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
      CHEF_FIXTURE_GATE: gate,
      CHEF_FIXTURE_REPHRASE_GATE: "1",
    });

    const project = await window.evaluate(
      (repositoryPath) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Rephrase Project",
          sources: [{ type: "local", path: repositoryPath }],
        }),
      repository,
    );

    if (project.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });
    const prompt = form.getByLabel("Prompt", { exact: true });
    const rephrase = form.getByRole("button", { name: "Rephrase prompt", exact: true });
    const mention = prompt
      .locator('[data-slot="composer-mention"]')
      .filter({ hasText: "frontend" });

    await expect(form.getByRole("button", { name: /^Model: Claude/ })).toBeVisible();
    await expect(rephrase).toBeDisabled();

    await prompt.pressSequentially("tidy the readme in @front");
    await prompt.press("Enter");
    await prompt.pressSequentially("please");
    await form.locator('input[type="file"]').setInputFiles({
      name: "screen.png",
      mimeType: "image/png",
      buffer: pixel,
    });

    const screen = prompt
      .locator('[data-slot="composer-mention"]')
      .filter({ hasText: "screen.png" });

    await expect(screen).toBeVisible();
    await expect(screen).not.toContainText("Attaching");

    const original = await prompt.textContent();

    await rephrase.click();
    const stop = form.getByRole("button", { name: "Stop rephrasing", exact: true });

    await expect(prompt).toHaveAttribute("aria-busy", "true");
    await expect(prompt).toHaveAttribute("contenteditable", "false");
    await expect(stop).toBeFocused();

    await desktop.screenshot(test.info().outputPath("rephrase-glow.png"));

    await stop.press("Escape");

    await expect(prompt).not.toHaveAttribute("aria-busy");
    await expect(prompt).toHaveText(original!);

    await writeFile(`${gate}.rephrase`, "");
    await form.getByRole("button", { name: "Rephrase prompt", exact: true }).click();

    await expect(prompt).toHaveText(
      /^Rephrased with 1 image\(s\):\s+clean up the readme in frontend\b.* please ?screen\.png\b/,
    );

    await expect(mention).toBeVisible();
    await expect(prompt).toBeFocused();

    // SAFETY: the controlled CLI writes one JSON record per line with these fields.
    const sent = (await readFile(fixture.logFile, "utf8"))
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { kind: string; prompt?: string; images?: unknown[] })
      .findLast((entry) => entry.kind === "prompt" && entry.prompt?.includes("<prompt>"));

    expect(sent?.prompt).toContain("tidy the readme in ⟦1⟧ please");
    expect(sent?.images).toHaveLength(1);

    await form.getByRole("button", { name: "Undo", exact: true }).click();

    await expect(prompt).toHaveText(original!);
    await expect(mention).toBeVisible();

    await prompt.press("End");
    await prompt.pressSequentially(" /reph");
    const action = window
      .getByRole("listbox", { name: "Skills and actions" })
      .getByRole("group", { name: "Actions" })
      .getByRole("option", { name: /rephrase/ });

    await expect(action).toBeVisible();

    await prompt.press("Enter");

    await expect(prompt).toHaveText(
      /^Rephrased with 1 image\(s\):\s+clean up the readme in frontend\b.* please ?screen\.png\b/,
    );

    await window.getByRole("link", { name: "Settings", exact: true }).click();
    await window.getByRole("link", { name: "Rephrase", exact: true }).click();
    const enabled = window.getByRole("switch", { name: "Rephrase prompts", exact: true });

    await expect(enabled).toBeChecked();

    await desktop.screenshot(test.info().outputPath("rephrase-settings.png"));
    await enabled.click();

    await expect(enabled).not.toBeChecked();

    await window.getByRole("link", { name: "Chef home", exact: true }).click();

    await expect(form.getByLabel("Prompt", { exact: true })).toBeVisible();
    await expect(form.getByRole("button", { name: "Rephrase prompt" })).toHaveCount(0);
  });
});
