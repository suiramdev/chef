import { expect, test } from "@playwright/test";

import { fixtureModel, withModelDesktop } from "./model-fixture";

test("Model settings expose the Auto effort option and the Auto effort limit", async () => {
  test.setTimeout(180_000);

  await withModelDesktop(
    async (desktop, fixture) => {
      const { window } = await fixture.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });
      await window.evaluate(() => {
        location.hash = "/settings/models";
      });

      const shotDir = process.env.AUTO_EFFORT_SHOT_DIR;
      const shot = (name: string) =>
        desktop.screenshot(shotDir ? `${shotDir}/${name}` : test.info().outputPath(name));

      const ceilingRow = window.getByText("Auto effort limit", { exact: true });

      await expect(ceilingRow).toBeVisible({ timeout: 60_000 });

      await ceilingRow.scrollIntoViewIfNeeded();
      await shot("settings-01-model-order.png");
      await window.getByLabel("Effort for Fixture Opus", { exact: true }).click();

      await expect(window.getByRole("option", { name: "Auto", exact: true })).toBeVisible();

      await shot("settings-02-effort-auto.png");
      await window.keyboard.press("Escape");
      await window.getByLabel("Auto effort limit", { exact: true }).click();

      await expect(window.getByRole("option", { name: "High", exact: true })).toBeVisible();

      await shot("settings-03-ceiling.png");
      await window.keyboard.press("Escape");
    },
    { models: [fixtureModel, { id: "fixture-haiku", name: "Fixture Haiku" }] },
  );
});
