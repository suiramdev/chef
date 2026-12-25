import { expect, test } from "@playwright/test";

import { openInstalled, openMoreLink, withDesktop } from "./desktop-fixture";

test("Analytics comes with Chef, and turning it off keeps it off without redrawing Chef", async () => {
  test.setTimeout(150_000);
  await withDesktop(async (desktop) => {
    const first = await desktop.launch();
    const enabled = first.getByRole("switch", { name: "Enable Analytics", exact: true });
    const panel = first.getByRole("tabpanel");

    await first.emulateMedia({ reducedMotion: "reduce" });
    await openMoreLink(first, "Analytics");

    await expect(first).toHaveURL(/#\/analytics$/);
    await expect(panel.getByText("Nothing spent yet", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("analytics-empty.png"));
    await openInstalled(first, "Plug-ins");

    await expect(enabled).toBeChecked();

    const row = panel.getByRole("listitem").filter({ has: enabled });

    for (const colorScheme of ["dark", "light"] as const) {
      await first.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await desktop.screenshot(test.info().outputPath(`bundled-plugin-${colorScheme}.png`));
    }

    await row.getByRole("button", { name: "More actions for Analytics", exact: true }).click();

    await expect(first.getByRole("menuitem")).toHaveText(["Show what it changes"]);

    await first.keyboard.press("Escape");

    const search = await first.getByRole("searchbox").first().elementHandle();

    await enabled.click();

    await expect(enabled).not.toBeChecked();
    await expect(first.getByRole("tab", { name: "Page not found", exact: true })).toBeVisible();
    expect(await search?.evaluate((element) => element.isConnected)).toBe(true);

    await first.getByRole("tab", { name: "Page not found", exact: true }).click();

    await expect(panel.getByRole("heading", { name: "Page not found" })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("analytics-off.png"));
    await desktop.close();

    const second = await desktop.launch();

    await second.getByRole("button", { name: "More", exact: true }).click();

    await expect(second.getByRole("link", { name: "Settings", exact: true })).toBeVisible();
    await expect(second.getByRole("link", { name: "Analytics", exact: true })).toHaveCount(0);

    await openInstalled(second, "Plug-ins");
    await second.getByRole("switch", { name: "Enable Analytics", exact: true }).click();
    await second.evaluate(() => {
      location.hash = "/analytics";
    });

    await expect(second.getByText("Nothing spent yet", { exact: true })).toBeVisible();
  });
});

test("Chef works in safe mode without the plug-ins that come with it", async () => {
  test.setTimeout(150_000);
  await withDesktop(async (desktop) => {
    const window = await desktop.launch();

    await openMoreLink(window, "Analytics");

    await expect(window.getByText("Nothing spent yet", { exact: true })).toBeVisible();

    await window.evaluate(() => globalThis.window.chef.setSafeMode(true));

    await expect(window.getByText(/Chef is in safe mode/)).toBeVisible();
    await expect(window.getByRole("link", { name: "Analytics", exact: true })).toHaveCount(0);

    await openMoreLink(window, "Settings");

    await expect(window).toHaveURL(/#\/settings\/general$/);
  });
});
