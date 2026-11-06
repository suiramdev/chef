import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { choosePi, withPiDesktop } from "./pi-fixture";

// SAFETY: no classifier model is configured here (no classifier credential), so Auto must show disabled with a reason rather than apply. Runs offline on the fixture model; no key needed.
async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

test("Without a classifier model, Auto is shown disabled in the composer and provider settings", async () => {
  test.setTimeout(180_000);

  await withPiDesktop(async (desktop, pi) => {
    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });

    const shotDir = process.env.AUTO_EFFORT_SHOT_DIR;
    const shot = (name: string) =>
      desktop.screenshot(shotDir ? `${shotDir}/${name}` : test.info().outputPath(name));

    const created = await request(window, {
      type: "create-project",
      name: "No classifier model",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    await window.getByRole("link", { name: "New mission", exact: true }).click();

    const form = window.getByRole("form", { name: "New mission", exact: true });

    await choosePi(window, form);

    const effort = form.getByRole("button", { name: /^Model options:/ });

    await expect(effort).toBeVisible();
    await expect(effort).toHaveText("Default");

    await effort.click();

    await expect(window.getByRole("menuitemradio", { name: "Default", exact: true })).toBeVisible();
    await expect(window.getByRole("menuitemradio", { name: /^Auto/ })).toBeVisible();
    await expect(
      window.getByText("Link a classifier model to enable", { exact: true }),
    ).toBeVisible();

    await shot("disabled-01-composer-auto-disabled.png");
    await window.keyboard.press("Escape");

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    const settings = window.getByRole("tabpanel", { name: "Settings" });
    const defaults = settings.getByText("Default model", { exact: true });

    await expect(defaults).toBeVisible({ timeout: 60_000 });
    await expect(settings.getByLabel("Effort", { exact: true })).toBeVisible();
    await expect(settings.getByText("Auto thinking ceiling", { exact: true })).toHaveCount(0);

    await defaults.scrollIntoViewIfNeeded();
    await shot("disabled-02-provider-defaults-no-ceiling.png");
    await settings.getByLabel("Effort", { exact: true }).click();

    await expect(window.getByRole("option", { name: "High", exact: true })).toBeVisible();
    await expect(window.getByRole("option", { name: /link a classifier model/i })).toBeVisible();

    await shot("disabled-03-effort-select-auto-disabled.png");
    await window.keyboard.press("Escape");
  });
});
