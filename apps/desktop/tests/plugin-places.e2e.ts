import { writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { openInstalled, withDesktop } from "./desktop-fixture";
import { createTeam, withModelDesktop } from "./model-fixture";
import { captureThemes, goTo, install, request, startMission, writePlugin } from "./plugin-fixture";
import { type Server, standaloneServer, startRemoteMission } from "./server-fixture";

const kit = (name: string) => `
import { definePlugin } from "@usechef/plugin-sdk/app";
import { Button } from "@usechef/ui/components/button";
import { createElement as h, useState } from "react";

const Leaf = ({ className }) => h("svg", { className, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor" }, h("path", { d: "M3 13C3 6 7 3 13 3c0 6-3 10-10 10Zm0 0 5-5" }));
const place = (id) => id === "local" ? "here" : "there";
const log = (...said) => sessionStorage.setItem("pressed", said.join(" · "));

export default definePlugin((chef) => {
  chef.button("mission-menu", {
    id: "taste",
    label: "Taste with ${name}",
    icon: Leaf,
    onPress: ({ mission }) => log("${name}", mission.name, place(mission.serverId), mission.archived ? "archived" : "active"),
  });

  chef.button("message-menu", {
    id: "quote",
    label: "Quote with ${name}",
    icon: Leaf,
    onPress: ({ message, missionId, agentId }) =>
      log("${name}", message.text, message.sentBy.type, place(message.serverId), missionId ? "mission" : agentId ? "agent chat" : "nowhere"),
  });

  chef.section("sidebar", {
    id: "shelf",
    title: "${name} shelf",
    component() {
      return h("div", { style: { padding: "4px 8px" } },
        h("p", null, chef.useMissions().length + " on the ${name} shelf"),
        h("a", { href: chef.href({ type: "page", id: "door" }) }, "Open the ${name} door"));
    },
  });

  chef.section("settings", {
    id: "spice",
    title: "${name} spice",
    component() {
      const [level, setLevel] = useState(0);
      return h(Button, { variant: "outline", onClick: () => setLevel(level + 1) }, "${name} spice level " + level);
    },
  });

  chef.section("settings", {
    id: "plate",
    title: "${name} plates",
    component: () => h("p", null, "Plates of ${name}"),
  });

  chef.missionBadge({
    id: "taste",
    title: "${name}",
    useBadge(mission) {
      const [label] = useState(mission.archived ? "Served" : "Fresh");
      return mission.name.includes("stew") ? null : { label, icon: Leaf, tone: "success" };
    },
  });

  chef.page({
    id: "door",
    title: "${name} door",
    sidebar: true,
    component: () => h("a", { href: chef.href({ type: "plugin-settings" }) }, "${name} settings"),
  });
});
`;

const pressed = (window: Page) => window.evaluate(() => sessionStorage.getItem("pressed"));

const menuItem = (window: Page, name: string) =>
  window.getByRole("menuitem", { name, exact: true });

async function pick(window: Page, name: string, expected: string): Promise<void> {
  await menuItem(window, name).click();

  await expect.poll(() => pressed(window)).toBe(expected);
  await expect(window.getByRole("menu")).toHaveCount(0);
}

async function pair(window: Page, server: Server): Promise<string> {
  const pairing = await server.pair();

  const added = await window.evaluate((input) => globalThis.window.chef.addServer(input), {
    address: pairing.url,
    code: pairing.code,
    name: "Kitchen",
  });

  return added.id;
}

const names = (items: Locator) =>
  items.evaluateAll((found) => found.map((item) => item.textContent?.trim()));

test("two plug-ins add to menus, rows, the sidebar and Settings the same way everywhere, in the user's order", async () => {
  test.setTimeout(300_000);
  await withModelDesktop(async (desktop, fixture) => {
    const directory = path.join(desktop.directory, "kitchen");
    const kitchen = await standaloneServer(directory, fixture.server);

    const use = async () => {
      await kitchen.start();
      await startRemoteMission(kitchen, "Kitchen soup", "Make a soup.");

      const { window } = await fixture.launch();
      const main = window.getByRole("navigation", { name: "Main", exact: true });

      await window.emulateMedia({ reducedMotion: "reduce" });
      await desktop.resize(1440, 900);
      await createTeam(window);
      const rice = await startMission(window, "Fried rice");

      await startMission(window, "Plain stew");
      await pair(window, kitchen);
      await openInstalled(window, "Plug-ins");

      for (const name of ["Basil", "Thyme"])
        await install(
          window,
          await writePlugin(desktop.directory, {
            id: name.toLowerCase(),
            name: `${name} kit`,
            app: kit(name),
          }),
          `${name} kit`,
        );

      await window
        .getByRole("tabpanel")
        .getByRole("button", { name: "More actions for Basil kit" })
        .click();

      await menuItem(window, "Show what it changes").click();

      const changes = window.getByRole("dialog", { name: "What Basil kit changes", exact: true });

      for (const line of [
        "Adds “Taste with Basil” to the menu of missions",
        "Adds “Quote with Basil” to the menu of messages",
        "Adds the section “Basil shelf” to the sidebar",
        "Adds the section “Basil spice” to its page in Settings",
        "Shows “Basil” on missions",
      ])
        await expect(changes.getByText(line, { exact: true })).toBeVisible();

      await captureThemes(window, desktop, "changes");
      await window.keyboard.press("Escape");
      await goTo(window, "/");

      const shelves = main.getByRole("group");
      const basilShelf = main.getByRole("group", { name: "Basil shelf", exact: true });
      const thymeShelf = main.getByRole("group", { name: "Thyme shelf", exact: true });

      await expect(basilShelf).toContainText("3 on the Basil shelf");
      expect(await names(shelves.getByRole("button"))).toEqual(["Basil shelf", "Thyme shelf"]);

      await thymeShelf.getByRole("button", { name: "Thyme shelf", exact: true }).press("Enter");

      await expect(thymeShelf.getByText("3 on the Thyme shelf")).toBeHidden();

      await desktop.resize(720, 800);
      await window.getByRole("button", { name: "Toggle sidebar", exact: true }).click();
      await basilShelf.getByRole("link", { name: "Open the Basil door", exact: true }).click();

      await expect(basilShelf).toHaveCount(0);
      await expect(window.getByRole("link", { name: "Basil settings", exact: true })).toBeVisible();

      await desktop.resize(1440, 900);
      await goTo(window, "/");

      const riceRow = main.getByRole("link", { name: "Fried rice", exact: true });
      const stewRow = main.getByRole("link", { name: "Plain stew", exact: true });
      const soupRow = main.getByRole("link", { name: "Kitchen soup", exact: true });

      await expect(riceRow).toHaveAccessibleDescription(/ Basil: Fresh Thyme: Fresh$/);
      await expect(stewRow).not.toHaveAccessibleDescription(/Basil|Thyme/);
      await expect(soupRow).toHaveAccessibleDescription(/On Kitchen.* Basil: Fresh Thyme: Fresh$/);

      await riceRow.click({ button: "right" });

      await expect(window.getByRole("menuitem")).toHaveText([
        "Rename",
        /^Mark as/,
        "Hand off",
        "Taste with Basil",
        "Taste with Thyme",
        "Archive",
        "Delete",
      ]);

      await window.keyboard.press("Escape");

      await expect(window.getByRole("menu")).toHaveCount(0);

      await captureThemes(window, desktop, "sidebar-menu", async () => {
        await window.keyboard.press("Escape");

        await expect(window.getByRole("menu")).toHaveCount(0);

        await riceRow.click({ button: "right" });

        await expect(menuItem(window, "Taste with Basil")).toBeVisible();
      });

      await pick(window, "Taste with Basil", "Basil · Fried rice · here · active");

      await soupRow.click({ button: "right" });
      await pick(window, "Taste with Thyme", "Thyme · Kitchen soup · there · active");

      await riceRow.focus();
      await window.getByRole("button", { name: "More actions for Fried rice" }).press("Enter");

      await expect(menuItem(window, "Rename")).toBeFocused();

      await window.keyboard.type("Taste with T");

      await expect(menuItem(window, "Taste with Thyme")).toBeFocused();

      await window.keyboard.press("Enter");

      await expect.poll(() => pressed(window)).toBe("Thyme · Fried rice · here · active");

      await soupRow.click();
      const title = window.getByRole("heading", { level: 1 }).getByRole("button");
      const details = window.getByRole("region", { name: "Mission details", exact: true });

      await expect(title).toHaveText("Kitchen soup");

      await title.click();

      await expect(details).toContainText("BasilFresh");

      await details.getByRole("button", { name: "More actions", exact: true }).click();
      await pick(window, "Taste with Basil", "Basil · Kitchen soup · there · active");

      await expect(details).toHaveCount(0);

      const answer = window.getByRole("article", { name: "Agent message", exact: true });
      const quoteFrom = async (message: Locator, label: string, expected: string) => {
        await message.locator('[data-slot="message-bubble"]').hover();
        await message.getByRole("button", { name: "More actions", exact: true }).click();
        await pick(window, label, expected);
      };

      await quoteFrom(
        answer,
        "Quote with Basil",
        "Basil · Fixture streamed reply. · agent · there · mission",
      );

      await goTo(window, `/missions/${rice}`);
      await quoteFrom(
        window.getByRole("article", { name: "You message", exact: true }),
        "Quote with Thyme",
        "Thyme · Cook: Fried rice · user · here · mission",
      );

      await captureThemes(window, desktop, "message-menu", async () => {
        await window.keyboard.press("Escape");

        await expect(window.getByRole("menu")).toHaveCount(0);

        await answer.locator('[data-slot="message-bubble"]').hover();
        await answer.getByRole("button", { name: "More actions", exact: true }).click();
      });

      await window.keyboard.press("Escape");

      const snapshot = await request(window, { type: "snapshot" });

      if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");
      const dev = snapshot.snapshot.bots.find((bot) => bot.name === "Dev")!;

      await goTo(window, `/agents/${dev.id}`);
      const chat = window.getByRole("form", { name: "Message Dev", exact: true });

      await chat.getByLabel("Message", { exact: true }).fill("Hello");
      await chat.getByRole("button", { name: "Send message", exact: true }).click();
      await quoteFrom(
        window.getByRole("article", { name: "You message", exact: true }),
        "Quote with Basil",
        "Basil · Hello · user · here · agent chat",
      );

      await request(window, { type: "set-mission-archived", missionId: rice, archived: true });
      const archive = window.getByRole("navigation", { name: "Archived missions", exact: true });
      const archivedRow = archive.getByRole("link", { name: "Fried rice", exact: true });

      await archive.getByRole("button", { name: "Archived", exact: true }).click();

      await expect(archivedRow).toHaveAccessibleDescription("Basil: Served Thyme: Served");

      await archivedRow.click({ button: "right" });
      await pick(window, "Taste with Basil", "Basil · Fried rice · here · archived");
      await archivedRow.focus();
      await archive.getByRole("button", { name: "More actions for Fried rice" }).press("Enter");
      await captureThemes(window, desktop, "archived-menu");

      await expect(window.getByRole("menuitem")).toHaveText([
        "Unarchive",
        "Taste with Basil",
        "Taste with Thyme",
        "Delete permanently",
      ]);

      await pick(window, "Taste with Thyme", "Thyme · Fried rice · here · archived");

      await archivedRow.click();
      await title.click();

      await expect(details).toContainText("ThymeServed");

      await details.getByRole("button", { name: "More actions", exact: true }).click();

      await expect(window.getByRole("menuitem")).toHaveText([
        "Taste with Basil",
        "Taste with Thyme",
      ]);

      await pick(window, "Taste with Basil", "Basil · Fried rice · here · archived");
      await goTo(window, "/settings/archive");

      const listed = window
        .getByRole("list", { name: "Archived missions", exact: true })
        .getByRole("listitem");

      await expect(listed).toContainText("Basil: Served");

      await listed.click({ button: "right" });
      await pick(window, "Taste with Thyme", "Thyme · Fried rice · here · archived");
      await listed.getByRole("button", { name: "More actions for Fried rice" }).click();
      await pick(window, "Taste with Basil", "Basil · Fried rice · here · archived");

      const settings = window.getByRole("navigation", { name: "Settings", exact: true });

      expect((await names(settings.getByRole("link"))).slice(-2)).toEqual([
        "Basil kit",
        "Thyme kit",
      ]);

      await goTo(window, "/plugins/thyme/door");
      await window.getByRole("link", { name: "Thyme settings", exact: true }).click();

      await expect(settings.getByRole("link", { name: "Thyme kit", exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );

      const spice = window.getByRole("region", { name: "Thyme spice", exact: true });

      await expect(window.getByRole("heading", { name: "Thyme kit", level: 1 })).toBeVisible();
      await expect(window.getByRole("region", { name: "Thyme plates" })).toContainText("Plates of");

      await spice.getByRole("button").press("Enter");

      await expect(spice.getByRole("button")).toHaveText("Thyme spice level 1");

      await captureThemes(window, desktop, "settings");
      await goTo(window, "/");

      await expect(basilShelf.getByText("3 on the Basil shelf")).toBeVisible();
      await expect(thymeShelf.getByText("3 on the Thyme shelf")).toBeHidden();

      await thymeShelf.getByRole("button", { name: "Thyme shelf", exact: true }).click();
      await window.getByLabel("Prompt", { exact: true }).fill("Keep simmering");
      await openInstalled(window, "Plug-ins");
      const tabs = window.getByRole("tablist", { name: "Open pages", exact: true });
      const opened = await names(tabs.getByRole("tab"));

      await window.getByRole("switch", { name: "Enable Basil kit", exact: true }).click();
      await goTo(window, "/");

      await expect(thymeShelf).toContainText("3 on the Thyme shelf");
      await expect(basilShelf).toHaveCount(0);
      await expect(window.getByLabel("Prompt", { exact: true })).toHaveText("Keep simmering");
      expect(await names(tabs.getByRole("tab"))).toEqual(
        opened.map((name) => (name === "Basil door" ? "Plug-in page" : name)),
      );

      await expect(soupRow).toHaveAccessibleDescription(/ Thyme: Fresh$/);

      await soupRow.click({ button: "right" });

      await expect(menuItem(window, "Taste with Thyme")).toBeVisible();
      await expect(menuItem(window, "Taste with Basil")).toHaveCount(0);

      await window.keyboard.press("Escape");
      await goTo(window, "/settings/plugins/basil");

      await expect(window.getByRole("heading", { name: "No settings here" })).toBeVisible();
      await expect(settings.getByRole("link", { name: "Basil kit", exact: true })).toHaveCount(0);

      await kitchen.stop();
    };

    await use().finally(() => kitchen.stop());
  });
});

const burnt = `
const burn = (what) => () => { throw new Error("The " + what + " burnt"); };

export default (chef) => {
  chef.button("mission-menu", { id: "burn", label: "Burn the mission", icon: burn("icon"), onPress: burn("mission") });
  chef.button("message-menu", { id: "burn", label: { not: "text" }, icon: burn("icon"), onPress: burn("message") });
  chef.section("sidebar", { id: "burn", title: "Oven", component: burn("sidebar") });
  chef.section("settings", { id: "burn", title: "Grill", component: burn("settings") });
  chef.missionBadge({ id: "burn", title: "Smoke", useBadge: burn("badge") });
};
`;

const mended = `
export default (chef) => {
  chef.section("sidebar", { id: "burn", title: "Oven", component: () => "The oven is clean" });
  chef.missionBadge({ id: "burn", title: "Smoke", useBadge: () => ({ label: "Gone", icon: () => null }) });
};
`;

test("a plug-in that throws in each place leaves Chef working, and its next build shows", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();
    const main = window.getByRole("navigation", { name: "Main", exact: true });
    const row = main.getByRole("link", { name: "Fried rice", exact: true });
    const oven = main.getByRole("group", { name: "Oven", exact: true });
    const folder = await writePlugin(desktop.directory, {
      id: "burnt",
      name: "Burnt",
      app: burnt,
    });

    await window.emulateMedia({ reducedMotion: "reduce" });
    const mission = await startMission(window, "Fried rice");

    const problem = async (message: string) => {
      await goTo(window, "/");
      await openInstalled(window, "Plug-ins");

      await expect(
        window.getByRole("tabpanel").getByRole("listitem").filter({ hasText: "Burnt" }),
      ).toContainText(message);
    };

    await openInstalled(window, "Plug-ins");
    await install(window, folder, "Burnt");
    await goTo(window, `/missions/${mission}`);

    await expect(oven).toContainText("Oven stopped working");
    await expect(row).not.toHaveAccessibleDescription(/Smoke/);

    await desktop.screenshot(test.info().outputPath("burnt-section.png"));
    await row.click({ button: "right" });
    await menuItem(window, "Burn the mission").click();

    await expect(window.getByText("The mission burnt", { exact: true })).toBeVisible();

    await problem("The mission burnt");
    await goTo(window, `/missions/${mission}`);

    const answer = window.getByRole("article", { name: "Agent message", exact: true });

    await answer.locator('[data-slot="message-bubble"]').hover();
    await answer.getByRole("button", { name: "More actions", exact: true }).click();

    await expect(window.getByRole("menuitem")).toHaveText([
      "Rewind to here",
      "Fork to new mission",
    ]);

    await window.keyboard.press("Escape");
    await goTo(window, "/settings/plugins/burnt");

    await expect(window.getByRole("region", { name: "Grill", exact: true })).toContainText(
      "Grill stopped working",
    );

    await problem("It failed: The sidebar burnt");
    await writeFile(path.join(folder, "dist", "app.js"), mended);
    await goTo(window, "/");

    await expect(oven).toContainText("The oven is clean", { timeout: 15_000 });
    await expect(row).toHaveAccessibleDescription(/Smoke: Gone$/);
  });
});

test("an unknown place or a second item with the same id stops the plug-in with a clear message", async () => {
  test.setTimeout(150_000);
  await withDesktop(async (desktop) => {
    const window = await desktop.launch();

    await openInstalled(window, "Plug-ins");

    for (const [id, app, message] of [
      [
        "lost",
        `export default (chef) => chef.section("attic", { id: "a", title: "A", component: () => null });`,
        'Chef has no place for sections called "attic". It has sidebar, settings.',
      ],
      [
        "twice",
        `export default (chef) => { for (const title of ["A", "B"]) chef.section("sidebar", { id: "a", title, component: () => null }); };`,
        'sidebar section "a" is added twice.',
      ],
    ] as const) {
      await install(window, await writePlugin(desktop.directory, { id, name: id, app }), id);

      await expect(
        window.getByRole("tabpanel").getByRole("listitem").filter({ hasText: id }),
      ).toContainText(message);
    }
  });
});
