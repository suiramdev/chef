import path from "node:path";

import { expect, test } from "@playwright/test";
import type { Locator, Page } from "playwright";

import { withDesktop, openFooterLink } from "./desktop-fixture";

async function settle(window: Page) {
  await window.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.timeline instanceof DocumentTimeline &&
            animation.effect?.getTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => animation)),
    ),
  );
}

test("the notifications opt-in toggles in General settings", async () => {
  const shots = process.env.CHEF_NOTIFY_SHOTS;

  await withDesktop(async (desktop) => {
    const window = await desktop.launch({ CHEF_DAEMON_LOOPBACK_ONLY: "1" });
    const shot = async (name: string, clip?: Locator) => {
      await settle(window);
      await desktop.screenshot(
        shots ? path.join(shots, `${name}.png`) : test.info().outputPath(`${name}.png`),
        clip,
      );
    };

    await openFooterLink(window, "Settings");
    await window.getByRole("link", { name: "Notifications", exact: true }).click();

    const section = window.getByRole("region", { name: "Notifications", exact: true });
    const toggle = section.getByRole("switch", { name: "Desktop notifications" });

    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-checked", "false");

    await shot("notifications-off", section);
    await toggle.click();

    await expect(toggle).toHaveAttribute("aria-checked", "true");

    await shot("notifications-on", section);
  });
});
