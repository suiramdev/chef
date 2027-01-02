import { homedir } from "node:os";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { chefCatalog, openInstalled } from "./desktop-fixture";
import { choosePi, withPiDesktop } from "./pi-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

test.skip(
  process.env.CHEF_E2E_CLAUDE !== "1",
  "Runs real turns on the signed-in claude CLI; set CHEF_E2E_CLAUDE=1 to run it.",
);

test("A conversation on the Claude bridge answers through the user's claude", async () => {
  test.setTimeout(240_000);
  await withPiDesktop(async (desktop, pi) => {
    const { window } = await pi.launch({ HOME: homedir() });

    await window.emulateMedia({ reducedMotion: "reduce" });

    await openInstalled(window, "Plug-ins");

    await window.getByRole("button", { name: "Add plug-in", exact: true }).click();
    const dialog = window.getByRole("form", { name: "Add a plug-in", exact: true });

    await dialog
      .getByLabel("Source", { exact: true })
      .fill(path.join(chefCatalog, "extensions", "chef-claude-bridge"));

    await dialog.getByRole("button", { name: "Install", exact: true }).click();

    const toggle = window
      .getByRole("tabpanel", { name: "Marketplace" })
      .getByRole("switch", { name: "Enable chef-claude-bridge", exact: true });

    await expect(toggle).toBeChecked();

    const created = await request(window, { type: "create-project", name: "Bridge", sources: [] });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    await window.evaluate(() => {
      location.hash = "/";
    });

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await choosePi(window, form, "Claude Haiku 4.5", "Claude Code");

    await form.getByLabel("Prompt", { exact: true }).fill("Reply with only the word: noted");

    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByRole("article", { name: "Agent message", exact: true })).toContainText(
      /noted/i,
      { timeout: 90_000 },
    );

    await desktop.screenshot(test.info().outputPath("claude-bridge-thread.png"));
  });
});
