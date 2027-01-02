import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { fixtureModel, withModelDesktop } from "./model-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

// SAFETY: only a recorded showcase run (CHEF_E2E_VIDEO_DIR) holds each step on screen; the normal run never waits.
async function pause(window: Page) {
  if (process.env.CHEF_E2E_VIDEO_DIR) await window.waitForTimeout(1500);
}

test("An Auto account default effort shows as Auto on the New mission composer", async () => {
  test.setTimeout(180_000);

  await withModelDesktop(
    async (_desktop, fixture) => {
      const { window } = await fixture.launch({
        CHEF_HIDE_WINDOW: process.env.CHEF_E2E_VIDEO_DIR ? undefined : "1",
      });

      await window.emulateMedia({ reducedMotion: "reduce" });

      const created = await request(window, {
        type: "create-project",
        name: "Auto default",
        sources: [],
      });

      if (created.type !== "project-created") throw new Error("Expected a real Project");

      await window.evaluate(() => {
        location.hash = "/settings/models";
      });

      const settings = window.getByRole("tabpanel", { name: "Settings" });
      const effortSetting = settings.getByLabel("Effort for Fixture Opus", { exact: true });

      await expect(effortSetting).toBeVisible({ timeout: 60_000 });

      await effortSetting.scrollIntoViewIfNeeded();
      await pause(window);
      await effortSetting.click();
      await window.getByRole("option", { name: "Auto", exact: true }).click();

      await expect(effortSetting).toHaveText(/Auto/);

      await pause(window);

      await window.getByRole("tab", { name: "New mission" }).click();

      const form = window.getByRole("form", { name: "New mission", exact: true });
      const model = form.getByRole("button", { name: /^Model: / });

      await expect(model).toHaveAccessibleDescription("Auto");

      await pause(window);

      await model.click();

      await window.getByRole("button", { name: "Effort Auto", exact: true }).click();

      await expect(
        window.getByRole("menuitemradio", { name: "Default (Auto)", exact: true }),
      ).toBeChecked();

      await pause(window);
      await window.keyboard.press("Escape");
      await window.keyboard.press("Escape");
    },
    { models: [fixtureModel, { id: "fixture-haiku", name: "Fixture Haiku" }] },
  );
});
