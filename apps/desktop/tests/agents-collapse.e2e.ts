import { expect, test } from "@playwright/test";

import { withDesktop } from "./desktop-fixture";

test("the Agents section of the sidebar collapses and expands from its heading, by mouse or keyboard", async () => {
  await withDesktop(async (desktop) => {
    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const sidebar = window.getByRole("navigation", { name: "Main", exact: true });
    const toggle = sidebar.getByRole("button", { name: "Agents", exact: true });
    const recruiter = sidebar.getByRole("link", { name: /^Recruiter,/ });
    const sidebarPanel = window.locator('[data-slot="sidebar-container"]');

    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(recruiter).toBeHidden();

    await toggle.click();

    await expect(recruiter).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    await desktop.screenshot(test.info().outputPath("agents-expanded.png"), sidebarPanel);

    await toggle.click();

    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(recruiter).toBeHidden();
    await expect(sidebar.getByRole("button", { name: "Add agent", exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("agents-collapsed.png"), sidebarPanel);

    await toggle.focus();
    await window.keyboard.press("Enter");

    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(recruiter).toBeVisible();

    await desktop.close();
  });
});
