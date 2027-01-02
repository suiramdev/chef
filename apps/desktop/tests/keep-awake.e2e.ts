import { expect, test } from "@playwright/test";

import { withDesktop } from "./desktop-fixture";

test("keeping the computer awake is off until turned on, then stays on across a restart", async () => {
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    let window = await desktop.launch();
    const open = () =>
      window.evaluate(() => {
        location.hash = "/settings/behavior";
      });

    const awake = () =>
      window.getByRole("switch", { name: "Keep the computer awake while agents work" });

    const pluggedIn = () => window.getByRole("switch", { name: "Only when plugged in" });

    await open();

    await expect(awake()).not.toBeChecked();
    await expect(pluggedIn()).toHaveCount(0);

    const reply = await window.evaluate(() => globalThis.window.chef.request({ type: "snapshot" }));

    if (reply.type !== "snapshot") throw new Error("Expected a snapshot");

    const { keepAwakeUnavailable } = reply.snapshot;

    if (keepAwakeUnavailable !== undefined) {
      await expect(awake()).toBeDisabled();
      await expect(window.getByText(keepAwakeUnavailable)).toBeVisible();

      return;
    }

    await awake().click();

    await expect(awake()).toBeChecked();
    await expect(pluggedIn()).toBeChecked();

    await pluggedIn().click();

    await expect(pluggedIn()).not.toBeChecked();

    await pluggedIn().scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("keep-awake.png"));

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch();
    await open();

    await expect(awake()).toBeChecked();
    await expect(pluggedIn()).not.toBeChecked();
  });
});
