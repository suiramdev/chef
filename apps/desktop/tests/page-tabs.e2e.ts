import { execFileSync } from "node:child_process";
import { symlink } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";

test("page tabs keep the New mission and follow-up drafts while switching to Settings and back", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(90_000);
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));

    const window = await desktop.launch({
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    });

    const created = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Tabs", sources: [] }),
    );

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    const tabs = window.getByRole("tablist", { name: "Open pages", exact: true });
    const tab = (name: string) => tabs.getByRole("tab", { name, exact: true });
    const newMission = window.getByRole("form", { name: "New mission", exact: true });
    const prompt = newMission.getByLabel("Prompt", { exact: true });

    await window.getByRole("link", { name: "New mission", exact: true }).click();

    await expect(window.getByRole("combobox", { name: "Project", exact: true })).toContainText(
      "Tabs",
    );

    await expect(prompt).toBeFocused();
    await expect(tabs.getByRole("tab")).toHaveCount(1);
    await expect(tabs.getByRole("button", { name: /^Close tab/ })).toHaveCount(0);

    await prompt.pressSequentially("Keep this draft");
    await window.getByRole("link", { name: "Settings", exact: true }).click();

    await expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
    await expect(newMission).toBeHidden();

    await window.getByRole("link", { name: "Appearance", exact: true }).click();

    await expect(tabs.getByRole("tab")).toHaveCount(2);

    await tab("New mission").click();

    await expect(prompt).toHaveText("Keep this draft");
    await expect(window).toHaveURL(/#\/(\?.*)?$/);

    await tab("New mission").press("ArrowRight");

    await expect(tab("Settings")).toBeFocused();
    await expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
    await expect(window).toHaveURL(/#\/settings\/appearance$/);

    await tab("Settings").press("ArrowLeft");

    await expect(tab("New mission")).toHaveAttribute("aria-selected", "true");
    await expect(prompt).toHaveText("Keep this draft");

    await newMission.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);
    await expect(tabs.getByRole("tab")).toHaveCount(2);
    await expect(tabs.getByRole("tab").first()).toHaveAttribute("aria-selected", "true");
    await expect(tabs.getByRole("tab").last()).toHaveAccessibleName("Settings");

    const followUp = window.getByRole("form", { name: "Send message", exact: true });
    const message = followUp.getByLabel("Message", { exact: true });

    await expect(followUp.getByRole("button", { name: "Send message", exact: true })).toBeEnabled({
      timeout: 20_000,
    });

    await message.click();
    await message.pressSequentially("Season it twice");
    await tab("Settings").click();

    await expect(followUp).toBeHidden();

    await tabs.getByRole("tab").first().click();

    await expect(message).toHaveText("Season it twice");

    await tab("Settings").hover();
    await tabs.getByRole("button", { name: "Close tab: Settings", exact: true }).click();

    await expect(tabs.getByRole("tab")).toHaveCount(1);
    await expect(message).toHaveText("Season it twice");

    await window.getByRole("link", { name: "New mission", exact: true }).click();

    await expect(tabs.getByRole("tab")).toHaveCount(2);
    await expect(prompt).toHaveText("");

    await tab("New mission").click({ button: "middle" });

    await expect(tabs.getByRole("tab")).toHaveCount(1);
    await expect(message).toHaveText("Season it twice");

    await window.getByRole("tab", { name: "Thread", exact: true }).click({ button: "middle" });

    await expect(window.getByRole("tab", { name: "Thread", exact: true })).toHaveCount(0);
    await expect(followUp).toBeHidden();

    const menuItem = (name: string) => window.getByRole("menuitem", { name, exact: true });

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await window.getByRole("link", { name: "Settings", exact: true }).click();

    await expect(tabs.getByRole("tab")).toHaveCount(3);

    await tab("New mission").click({ button: "right" });

    await expect(menuItem("Close tabs to the left")).toBeEnabled();
    await expect(menuItem("Close tabs to the right")).toBeEnabled();

    await menuItem("Close tabs to the right").click();

    await expect(tabs.getByRole("tab")).toHaveCount(2);
    await expect(tab("New mission")).toHaveAttribute("aria-selected", "true");

    await tab("New mission").click({ button: "right" });

    await expect(menuItem("Close tabs to the right")).toBeDisabled();

    await menuItem("Close other tabs").click();

    await expect(tabs.getByRole("tab")).toHaveCount(1);
    await expect(tab("New mission")).toHaveAttribute("aria-selected", "true");

    await tab("New mission").click({ button: "right" });

    await expect(menuItem("Close")).toBeDisabled();
    await expect(menuItem("Close other tabs")).toBeDisabled();

    await window.keyboard.press("Escape");
    await window.getByRole("link", { name: "Settings", exact: true }).click();
    await tab("Settings").click({ button: "right" });
    await menuItem("Close tabs to the left").click();

    await expect(tabs.getByRole("tab")).toHaveCount(1);
    await expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
  });
});
