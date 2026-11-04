import { execFileSync } from "node:child_process";
import { symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";

test("the Mission lists its running subagents above the composer, links each to its delegated mission, and clears the list once they finish", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));
    const gate = path.join(desktop.directory, "subagents-gate");
    const window = await desktop.launch({
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
      CHEF_FIXTURE_GATE: gate,
    });

    await window.emulateMedia({ reducedMotion: "reduce" });
    const created = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Subagents", sources: [] }),
    );

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const harness = window.getByRole("button", { name: /^Model: / });

    await expect(harness).toHaveAccessibleName(/^Model: Claude/);

    await harness.click();
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
    await picker.getByRole("button", { name: /^Claude/ }).click();
    await picker.getByRole("option", { name: "Default (Fixture Opus)", exact: true }).click();

    const mission = "Inspect the pantry fixture:child-gated";
    await window
      .getByLabel("Prompt", { exact: true })
      .fill(`fixture:delegate=${JSON.stringify([{ mission, tools: ["Read"] }])}`);

    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    const running = window.getByRole("region", { name: "Running subagents", exact: true });
    const delegated = window.getByRole("region", { name: "Delegated mission", exact: true });

    await expect(running).toBeVisible({ timeout: 20_000 });
    await expect(running.getByRole("status")).toHaveText("1 subagent running");

    const row = running.getByRole("listitem");

    await expect(row).toHaveCount(1);
    await expect(row).toContainText(mission);
    await expect(row).toContainText(/Running · No tool calls yet · \d+s/);
    await expect(delegated.getByText("before-close", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("running-subagents.png"));

    const show = row.getByRole("button", {
      name: `Show delegated mission: ${mission}`,
      exact: true,
    });

    await show.focus();
    await show.press("Enter");

    await expect(delegated).toBeFocused();
    await expect(delegated).toBeInViewport();

    await desktop.resize(720, 600);

    await expect(row).toBeInViewport();
    await expect(window.getByRole("button", { name: "Stop agent", exact: true })).toBeInViewport();

    await desktop.resize(1280, 900);

    await writeFile(`${gate}.closed`, "");
    await writeFile(`${gate}.reopened`, "");

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await expect(running).toHaveCount(0);
    await expect(
      delegated.getByRole("button", { name: "Delegated mission · Completed", exact: true }),
    ).toBeVisible();
  });
});
