import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { chefCatalog, openInstalled } from "./desktop-fixture";
import { choosePi, withPiDesktop } from "./pi-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

const plugin = path.join(chefCatalog, "extensions", "chef-antigravity-bridge");
const scripted = path.resolve(__dirname, "../../daemon/tests/fixtures/scripted-agy.mjs");

test("A Google plan signs in through the Antigravity CLI and runs a mission", async () => {
  test.skip(process.platform === "win32", "The scripted agy is a shell script.");
  test.setTimeout(180_000);

  await withPiDesktop(async (desktop, pi) => {
    const state = path.join(desktop.dataDirectory, "agy");
    const bin = path.join(desktop.dataDirectory, "agy-bin");

    await mkdir(state, { recursive: true });
    await mkdir(bin, { recursive: true });
    await writeFile(
      path.join(bin, "agy"),
      `#!/bin/sh\nexec '${process.execPath}' '${scripted}' "$@"\n`,
      { mode: 0o755 },
    );

    const { window } = await pi.launch({
      CHEF_TEST_AGY_STATE: state,
      PATH: [bin, process.env.PATH].join(path.delimiter),
    });

    await window.emulateMedia({ reducedMotion: "reduce" });
    await openInstalled(window, "Plug-ins");
    await window.getByRole("button", { name: "Add plug-in", exact: true }).click();

    const form = window.getByRole("form", { name: "Add a plug-in", exact: true });

    await form.getByLabel("Source", { exact: true }).fill(plugin);
    await form.getByRole("button", { name: "Install", exact: true }).click();

    await expect(
      window
        .getByRole("tabpanel", { name: "Marketplace" })
        .getByRole("switch", { name: "Enable chef-antigravity-bridge", exact: true }),
    ).toBeChecked();

    await window.evaluate(() => {
      location.hash = "/settings/models";
    });

    await window.getByRole("button", { name: "Add account", exact: true }).click();

    const dialog = window.getByRole("dialog");

    await dialog.getByRole("combobox", { name: "Provider", exact: true }).fill("Antigravity CLI");
    await window.getByRole("option", { name: "Antigravity CLI", exact: true }).click();
    await desktop.screenshot(test.info().outputPath("antigravity-provider.png"));
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();

    const code = dialog.getByLabel("Paste the authorization code Google shows", { exact: true });

    await expect(code).toBeVisible({ timeout: 20_000 });

    await desktop.screenshot(test.info().outputPath("antigravity-sign-in.png"));
    await code.fill("4/code");
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(dialog).toHaveCount(0, { timeout: 20_000 });
    await expect(
      window.getByRole("region", { name: "Antigravity CLI", exact: true }),
    ).toBeVisible();

    await desktop.screenshot(test.info().outputPath("antigravity-account.png"));

    const created = await request(window, { type: "create-project", name: "Pantry", sources: [] });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    await window.evaluate(() => {
      location.hash = "/";
    });

    await window.getByRole("link", { name: "New mission", exact: true }).click();

    const mission = window.getByRole("form", { name: "New mission", exact: true });

    await choosePi(window, mission, "Gemini 4 Hydrogen", "Antigravity CLI");
    await mission.getByLabel("Prompt", { exact: true }).fill("Use the shelf");
    await mission.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByRole("article", { name: "Agent message", exact: true })).toContainText(
      "The shelf holds nothing",
      { timeout: 30_000 },
    );

    await desktop.screenshot(test.info().outputPath("antigravity-thread.png"));
  });
});
