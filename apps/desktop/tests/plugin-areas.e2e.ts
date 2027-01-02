import { writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { openInstalled, withDesktop } from "./desktop-fixture";
import { withModelDesktop } from "./model-fixture";
import {
  captureThemes,
  clickAppMenu,
  goTo,
  install,
  startMission,
  writePlugin,
} from "./plugin-fixture";

const wrapper = (name: string) => `
import { definePlugin } from "@usechef/plugin-sdk/app";
import { Button } from "@usechef/ui/components/button";
import { createElement as h, useState } from "react";

const wrap = (area, describe) => function Wrapped({ Original, ...given }) {
  const [shown, setShown] = useState(true);

  return h("section", { "aria-label": "${name} " + area, className: "wrap wrap-" + area },
    h("p", null, "${name}: " + describe(given)),
    h(Button, { variant: "outline", size: "sm", onClick: () => setShown(!shown) }, shown ? "${name} hides the rest" : "${name} shows the rest"),
    shown && h(Original));
};

export default definePlugin((chef) => {
  chef.area("sidebar", { component: wrap("sidebar", ({ collapsed }) => collapsed ? "narrow" : "wide") });
  chef.area("home", { component: wrap("home", ({ projectId }) => projectId ?? "no project") });
  chef.area("mission-header", {
    component: wrap("header", ({ mission, sidebarOpen }) => mission.name + (sidebarOpen ? ", open" : ", closed")),
  });
  chef.styles(".wrap { display: flex; min-height: 0; flex-direction: column; } .wrap-sidebar, .wrap-home { flex: 1; } .wrap p { padding: 4px 12px; font-size: 12px; }");
});
`;

const areas = (window: Page, plugin: string) => ({
  sidebar: window.getByRole("region", { name: `${plugin} sidebar`, exact: true }),
  home: window.getByRole("region", { name: `${plugin} home`, exact: true }),
  header: window.getByRole("region", { name: `${plugin} header`, exact: true }),
});

async function manage(window: Page, desktop: Parameters<typeof clickAppMenu>[0]) {
  await clickAppMenu(desktop, "manage-plugins");

  await expect(window.getByRole("heading", { name: "Plug-ins", level: 1 })).toBeVisible();
}

test("two plug-ins replace the same areas in the user's order, with Chef's own version inside", async () => {
  test.setTimeout(240_000);
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();
    const main = window.getByRole("navigation", { name: "Main", exact: true });
    const prompt = window.getByLabel("Prompt", { exact: true });
    const basil = areas(window, "Basil");
    const thyme = areas(window, "Thyme");

    await window.emulateMedia({ reducedMotion: "reduce" });
    await desktop.resize(1440, 900);
    const mission = await startMission(window, "Fried rice");

    await goTo(window, "/");
    await prompt.fill("Keep simmering");
    await openInstalled(window, "Plug-ins");

    for (const name of ["Basil", "Thyme"])
      await install(
        window,
        await writePlugin(desktop.directory, {
          id: name.toLowerCase(),
          name,
          app: wrapper(name),
        }),
        name,
      );

    const listed = window.getByRole("tabpanel").getByRole("listitem");

    await expect(listed.filter({ hasText: /^Basil/ })).toContainText(
      "Changes the same part as Thyme",
    );

    await window
      .getByRole("tabpanel")
      .getByRole("button", { name: "More actions for Basil", exact: true })
      .click();

    await window.getByRole("menuitem", { name: "Show what it changes", exact: true }).click();
    const changes = window.getByRole("dialog", { name: "What Basil changes", exact: true });

    await expect(changes.getByRole("listitem")).toHaveText([
      "Replaces the sidebarAlso replaced by Thyme.",
      "Replaces the home pageAlso replaced by Thyme.",
      "Replaces the header of missionsAlso replaced by Thyme.",
    ]);

    await captureThemes(window, desktop, "area-changes");
    await window.keyboard.press("Escape");
    await goTo(window, "/");

    await expect(basil.sidebar.getByRole("region", { name: "Thyme sidebar" })).toBeVisible();
    await expect(thyme.sidebar.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(basil.home.getByRole("region", { name: "Thyme home" })).toContainText(
      "Thyme: no project",
    );

    await expect(prompt).toHaveText("Keep simmering");

    await captureThemes(window, desktop, "areas-home");

    await thyme.sidebar.getByRole("button", { name: "Thyme hides the rest" }).press("Enter");

    await expect(main).toHaveCount(0);
    await expect(basil.sidebar).toContainText("Basil: wide");

    await thyme.sidebar.getByRole("button", { name: "Thyme shows the rest" }).press("Enter");
    await window.getByRole("button", { name: "Toggle sidebar", exact: true }).click();

    await expect(thyme.sidebar).toContainText("Thyme: narrow");

    await window.getByRole("button", { name: "Toggle sidebar", exact: true }).click();
    await main.getByRole("link", { name: "Fried rice", exact: true }).click();

    await expect(basil.header.getByRole("region", { name: "Thyme header" })).toContainText(
      "Thyme: Fried rice, closed",
    );

    await thyme.header.getByRole("button", { name: "Mission sidebar", exact: true }).click();

    await expect(thyme.header).toContainText("Thyme: Fried rice, open");

    await captureThemes(window, desktop, "areas-mission");

    const message = window.getByRole("combobox", { name: "Message", exact: true });
    const tabs = window.getByRole("tablist", { name: "Open pages", exact: true }).getByRole("tab");

    await message.fill("More salt");
    await manage(window, desktop);
    const opened = await tabs.allTextContents();

    await window.getByRole("button", { name: "More plug-in actions", exact: true }).click();
    await window.getByRole("menuitem", { name: "Change order…", exact: true }).click();
    const order = window.getByRole("dialog", { name: "Order of plug-ins", exact: true });

    await order.getByRole("button", { name: "Move Thyme", exact: true }).press("ArrowUp");
    await order.getByRole("button", { name: "Save order", exact: true }).click();
    await goTo(window, `/missions/${mission}`);

    await expect(thyme.header.getByRole("region", { name: "Basil header" })).toBeVisible();

    await manage(window, desktop);
    await window.getByRole("switch", { name: "Enable Thyme", exact: true }).click();
    await goTo(window, `/missions/${mission}`);

    await expect(basil.header).toContainText("Basil: Fried rice, open");
    await expect(thyme.header).toHaveCount(0);
    await expect(message).toHaveText("More salt");
    expect(await tabs.allTextContents()).toEqual(opened);

    await manage(window, desktop);
    await window.getByRole("switch", { name: "Enable Basil", exact: true }).click();
    await goTo(window, "/");

    await expect(basil.sidebar).toHaveCount(0);
    await expect(main).toBeVisible();
    await expect(prompt).toHaveText("Keep simmering");
  });
});

const burnt = `
const burn = (what) => ({ component: () => { throw new Error("The " + what + " burnt"); } });

export default (chef) => {
  chef.area("sidebar", burn("sidebar"));
  chef.area("home", burn("home page"));
  chef.area("mission-header", burn("header"));
};
`;

const mended = `
export default (chef) => chef.area("home", { component: () => "The home page is clean" });
`;

test("an area that throws shows the next plug-in's version, then Chef's, and its next build shows", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();
    const basil = areas(window, "Basil");
    const row = window
      .getByRole("tabpanel")
      .getByRole("listitem")
      .filter({ hasText: /^Burnt/ });

    const folder = await writePlugin(desktop.directory, {
      id: "burnt",
      name: "Burnt",
      app: burnt,
    });

    await window.emulateMedia({ reducedMotion: "reduce" });
    const mission = await startMission(window, "Fried rice");

    await openInstalled(window, "Plug-ins");
    await install(window, folder, "Burnt");
    await goTo(window, "/");

    await expect(window.getByText("Burnt failed", { exact: true })).toBeVisible();
    await expect(window.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
    await expect(window.getByLabel("Prompt", { exact: true })).toBeVisible();

    await goTo(window, `/missions/${mission}`);

    await expect(window.getByText("The header burnt", { exact: true })).toBeVisible();
    await expect(window.getByRole("heading", { name: "Fried rice", level: 1 })).toBeVisible();

    await manage(window, desktop);

    await expect(row).toContainText("It failed: The header burnt");

    await install(
      window,
      await writePlugin(desktop.directory, { id: "basil", name: "Basil", app: wrapper("Basil") }),
      "Basil",
    );

    await goTo(window, "/");

    await expect(basil.sidebar.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(basil.home.getByLabel("Prompt", { exact: true })).toBeVisible();

    await writeFile(path.join(folder, "dist", "app.js"), mended);

    await expect(window.getByText("The home page is clean", { exact: true })).toBeVisible({
      timeout: 15_000,
    });

    await expect(basil.home).toHaveCount(0);
    await expect(basil.sidebar).toBeVisible();
  });
});

const locked = `
export default (chef) => {
  for (const place of ["sidebar", "home", "mission-header"])
    chef.area(place, { component: () => "Nothing to see" });
};
`;

test("a plug-in that hides every link can still be turned off from the Help menu", async () => {
  test.setTimeout(150_000);
  await withDesktop(async (desktop) => {
    const window = await desktop.launch();
    const main = window.getByRole("navigation", { name: "Main", exact: true });
    const enabled = window.getByRole("switch", { name: "Enable Locked", exact: true });

    await window.emulateMedia({ reducedMotion: "reduce" });
    await openInstalled(window, "Plug-ins");
    await install(
      window,
      await writePlugin(desktop.directory, { id: "locked", name: "Locked", app: locked }),
      "Locked",
    );

    await window.reload();
    await goTo(window, "/");

    await expect(window.getByText("Nothing to see")).toHaveCount(2);
    await expect(main).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("locked.png"));
    await clickAppMenu(desktop, "enter-safe-mode");

    await expect(main).toBeVisible();
    await expect(window.getByText("Nothing to see")).toHaveCount(0);

    await clickAppMenu(desktop, "leave-safe-mode");

    await expect(window.getByText("Nothing to see")).toHaveCount(2);

    await manage(window, desktop);
    await enabled.click();

    await expect(enabled).not.toBeChecked();

    await goTo(window, "/");

    await expect(main).toBeVisible();
    await expect(window.getByLabel("Prompt", { exact: true })).toBeVisible();
  });
});
