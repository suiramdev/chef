import { expect, test } from "@playwright/test";

import { withPiDesktop } from "./pi-fixture";

// SAFETY: showcases the provider-settings UI with a configured classifier model (TypeSafe's Jev), so it needs a real key and network. Skipped unless JEV_API_KEY is set, keeping the default suite offline.
const JEV_API_KEY = process.env.JEV_API_KEY;

test("Model settings expose the Auto effort option and the Auto thinking ceiling", async () => {
  test.skip(!JEV_API_KEY, "Set JEV_API_KEY to run the settings showcase.");
  test.setTimeout(180_000);

  await withPiDesktop(async (desktop, pi) => {
    const { window } = await pi.launch({ TYPESAFE_API_KEY: JEV_API_KEY });

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(() => {
      location.hash = "/settings/models/connections";
    });

    const shotDir = process.env.AUTO_EFFORT_SHOT_DIR;
    const shot = (name: string) =>
      desktop.screenshot(shotDir ? `${shotDir}/${name}` : test.info().outputPath(name));

    const typesafe = window.getByText("TypeSafe", { exact: true });

    await expect(typesafe).toBeVisible({ timeout: 60_000 });

    await typesafe.scrollIntoViewIfNeeded();
    await shot("settings-00-provider-list.png");
    await window.getByRole("link", { name: "Defaults", exact: true }).click();

    const ceilingRow = window.getByText("Auto thinking ceiling", { exact: true });

    await expect(ceilingRow).toBeVisible({ timeout: 60_000 });

    await ceilingRow.scrollIntoViewIfNeeded();
    await shot("settings-01-provider-defaults.png");
    await window.getByLabel("Effort", { exact: true }).click();

    await expect(window.getByRole("option", { name: "Auto", exact: true })).toBeVisible();

    await shot("settings-02-effort-auto.png");
    await window.keyboard.press("Escape");
    await window.getByLabel("Auto thinking ceiling", { exact: true }).click();

    await expect(window.getByRole("option", { name: "High", exact: true })).toBeVisible();

    await shot("settings-03-ceiling.png");
    await window.keyboard.press("Escape");
  });
});
