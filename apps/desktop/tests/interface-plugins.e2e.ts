import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { type DesktopFixture, openInstalled, withDesktop } from "./desktop-fixture";

async function writePlugin(
  directory: string,
  { id, name, app }: { id: string; name: string; app: string },
): Promise<string> {
  const folder = path.join(directory, id);

  await mkdir(path.join(folder, "dist"), { recursive: true });
  await writeFile(
    path.join(folder, "package.json"),
    JSON.stringify({
      name: `chef-${id}`,
      version: "1.0.0",
      chef: { id, name, sdk: "^0.1.0", app: "dist/app.js" },
    }),
  );

  await writeFile(path.join(folder, "dist", "app.js"), app);

  return folder;
}

async function install(window: Page, folder: string, name: string) {
  await window.getByRole("button", { name: "Add plug-in", exact: true }).first().click();
  await window.getByLabel("Source", { exact: true }).fill(folder);
  await window.getByRole("button", { name: "Install", exact: true }).click();

  await expect(window.getByRole("switch", { name: `Enable ${name}`, exact: true })).toBeChecked({
    timeout: 20_000,
  });
}

const clickAppMenu = (desktop: DesktopFixture, id: string) =>
  desktop.application().evaluate(({ Menu }, item) => {
    const found = Menu.getApplicationMenu()?.getMenuItemById(item);

    if (!found?.visible) throw new Error(`The app menu has no ${item}`);
    found.click();
  }, id);

const banner = `
import { definePlugin } from "@chef/plugin-sdk/app";
import { Button } from "@chef/ui/components/button";
import { useState } from "react";
import { jsx, jsxs } from "react/jsx-runtime";

function Sidebar({ Original, props }) {
  const [count, setCount] = useState(0);

  return jsxs("div", {
    style: { display: "contents" },
    children: [
      jsx(Original, { ...props }),
      jsx("div", {
        style: { position: "fixed", right: 24, bottom: 24, zIndex: 40 },
        children: jsx(Button, {
          onClick: () => setCount(count + 1),
          children: "Stirred " + count,
        }),
      }),
    ],
  });
}

export default definePlugin((chef) => {
  chef.component("desktop:app/Navigation#Navigation", Sidebar);
  chef.press("desktop:app/Navigation#MainNavigation/Link[/drafts]", (next) => {
    sessionStorage.setItem("pressed", String(Number(sessionStorage.getItem("pressed")) + 1));
    if (sessionStorage.getItem("letThrough")) next();
  });
  chef.component("desktop:app/Gone#Gone", Sidebar);
  chef.onDispose(() => { sessionStorage.setItem("disposed", "yes"); });
});
`;

const broken = `
export default (chef) => {
  chef.component("desktop:app/Navigation#Navigation", () => { throw new Error("The pot boiled over"); });
};
`;

const endless = `
export default () => { while (true) {} };
`;

test("a Chef plug-in overrides unprepared parts of the interface, and turning it off restores Chef", async () => {
  test.setTimeout(150_000);
  await withDesktop(async (desktop) => {
    const folder = await writePlugin(desktop.directory, {
      id: "banner",
      name: "Banner",
      app: banner,
    });

    const window = await desktop.launch();
    const main = window.getByRole("navigation", { name: "Main", exact: true });
    const drafts = main.getByRole("link", { name: "Drafts", exact: true });

    await window.emulateMedia({ reducedMotion: "reduce" });
    await openInstalled(window, "Plug-ins");
    await install(window, folder, "Banner");

    const stirred = window.getByRole("button", { name: /^Stirred/ });

    await stirred.click();

    await expect(stirred).toHaveText("Stirred 1");

    const tabs = window.getByRole("tablist", { name: "Open pages", exact: true });

    await expect(tabs.getByRole("tab")).toHaveCount(2);

    await tabs.getByRole("tab", { name: "New mission", exact: true }).click();
    await drafts.click();

    await expect.poll(() => window.evaluate(() => sessionStorage.getItem("pressed"))).toBe("1");
    await expect(window).not.toHaveURL(/#\/drafts/);

    await window.evaluate(() => sessionStorage.setItem("letThrough", "yes"));
    await drafts.press("Enter");

    await expect(window).toHaveURL(/#\/drafts/);

    await tabs.getByRole("tab", { name: "Marketplace", exact: true }).click();
    const row = window.getByRole("tabpanel").getByRole("listitem").filter({ hasText: "Banner" });

    await expect(row).toContainText("1 of its changes is off in this Chef");

    await desktop.screenshot(test.info().outputPath("plugin-installed.png"));
    await row.getByRole("button", { name: "More actions for Banner", exact: true }).click();
    await window.getByRole("menuitem", { name: "Show what it changes", exact: true }).click();

    const changes = window.getByRole("dialog", { name: "What Banner changes", exact: true });

    await expect(changes.getByText("Not in this Chef", { exact: true })).toBeVisible();
    await expect(changes.getByText("On", { exact: true })).toHaveCount(2);

    await desktop.screenshot(test.info().outputPath("plugin-changes.png"));
    await window.keyboard.press("Escape");

    await window.getByRole("switch", { name: "Enable Banner", exact: true }).click();

    await expect(stirred).toHaveCount(0);
    await expect.poll(() => window.evaluate(() => sessionStorage.getItem("disposed"))).toBe("yes");
  });
});

test("a crashing plug-in falls back to Chef, and unsent text survives turning one on", async () => {
  test.setTimeout(150_000);
  await withDesktop(async (desktop) => {
    const folder = await writePlugin(desktop.directory, {
      id: "broken",
      name: "Broken",
      app: broken,
    });

    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await window.getByLabel("Prompt", { exact: true }).fill("Keep the stock simmering");
    await openInstalled(window, "Plug-ins");
    await install(window, folder, "Broken");

    await expect(window.getByText("Broken failed", { exact: true })).toBeVisible();
    await expect(
      window.getByRole("navigation", { name: "Marketplace", exact: true }),
    ).toBeVisible();

    await expect(
      window.getByRole("tabpanel").getByRole("listitem").filter({ hasText: "Broken" }),
    ).toContainText("The pot boiled over");

    await window.getByRole("tab", { name: "New mission", exact: true }).click();

    await expect(window.getByLabel("Prompt", { exact: true })).toHaveText(
      "Keep the stock simmering",
    );
  });
});

test("a plug-in that never finishes starting leads to safe mode", async () => {
  test.setTimeout(150_000);
  await withDesktop(async (desktop) => {
    const folder = await writePlugin(desktop.directory, {
      id: "endless",
      name: "Endless",
      app: endless,
    });

    const window = await desktop.launch();

    const shownText = () =>
      desktop.application().evaluate(async ({ BrowserWindow }): Promise<string> => {
        const [shown] = BrowserWindow.getAllWindows();
        const text = shown!.webContents.executeJavaScript("document.body.innerText");
        const stuck = new Promise<string>((resolve) => setTimeout(() => resolve("stuck"), 1000));

        return Promise.race([text, stuck]);
      });

    await openInstalled(window, "Plug-ins");
    await window.getByRole("button", { name: "Add plug-in", exact: true }).first().click();
    await window.getByLabel("Source", { exact: true }).fill(folder);
    await window.getByRole("button", { name: "Install", exact: true }).click();

    await expect.poll(shownText, { timeout: 60_000 }).toContain("Chef started in safe mode");
  });
});

test("after a start that never finished, safe mode lets the user turn a plug-in off", async () => {
  test.setTimeout(150_000);
  await withDesktop(async (desktop) => {
    const folder = await writePlugin(desktop.directory, {
      id: "banner",
      name: "Banner",
      app: banner,
    });

    const first = await desktop.launch();

    await openInstalled(first, "Plug-ins");
    await install(first, folder, "Banner");

    await expect(first.getByRole("button", { name: /^Stirred/ })).toBeVisible();

    await clickAppMenu(desktop, "enter-safe-mode");

    await expect(first.getByRole("button", { name: /^Stirred/ })).toHaveCount(0);

    await clickAppMenu(desktop, "leave-safe-mode");

    await expect(first.getByRole("button", { name: /^Stirred/ })).toBeVisible();

    await desktop.close();
    await writeFile(path.join(desktop.dataDirectory, "profile", "plugins-starting"), "");

    const window = await desktop.launch();

    await expect(window.getByText("Chef started in safe mode", { exact: true })).toBeVisible();
    await expect(window.getByRole("button", { name: /^Stirred/ })).toHaveCount(0);

    await openInstalled(window, "Plug-ins");

    await expect(window.getByText("Chef is in safe mode", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("plugin-safe-mode.png"));

    const enabled = window.getByRole("switch", { name: "Enable Banner", exact: true });

    await enabled.click();

    await expect(enabled).not.toBeChecked();

    await window.getByRole("button", { name: "Leave safe mode", exact: true }).click();

    await expect(window.getByText("Chef is in safe mode", { exact: true })).toHaveCount(0);
    await expect(window.locator("#main-content")).toHaveAttribute("aria-busy", "false");
    await expect(window.getByRole("button", { name: /^Stirred/ })).toHaveCount(0);
  });
});

test("Inspect interface gives the address of any part, by mouse or keyboard", async () => {
  test.setTimeout(150_000);
  await withDesktop(async (desktop) => {
    const window = await desktop.launch();

    await openInstalled(window, "Plug-ins");
    await clickAppMenu(desktop, "inspect-interface");

    await expect(window.getByText("Point at any part of Chef", { exact: true })).toBeVisible();

    await window.keyboard.press("Escape");

    await expect(window.getByText("Point at any part of Chef", { exact: true })).toHaveCount(0);

    await window.getByRole("button", { name: "More plug-in actions", exact: true }).click();
    await window.getByRole("menuitem", { name: "Inspect interface", exact: true }).click();
    await window.getByRole("button", { name: "Add plug-in", exact: true }).first().click();

    const parts = window.getByRole("dialog", { name: "Parts you can override", exact: true });

    await expect(parts).toContainText(
      "desktop:pages/marketplace/ui/PluginsSection#MarketplacePlugins/Button[Add plug-in]",
    );

    await expect(window.getByRole("dialog", { name: "Add a plug-in", exact: true })).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("plugin-inspector.png"));
    await window.keyboard.press("Escape");

    await expect(parts).toHaveCount(0);
  });
});
