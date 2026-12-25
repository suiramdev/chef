import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { promisify } from "node:util";

import type { Command, Reply } from "@chef/protocol";
import { expect, type Page, test } from "@playwright/test";

import { openInstalled, withDesktop } from "./desktop-fixture";
import { missionSidebar, openMissionTool } from "./mission-sidebar";
import { choosePi, createTeam, withPiDesktop } from "./pi-fixture";
import { install, writePlugin } from "./plugin-fixture";

const request = (window: Page, command: Command): Promise<Reply> =>
  window.evaluate((value) => globalThis.window.chef.request(value), command);

const pantry = `
import { definePlugin } from "@chef/plugin-sdk/app";
import { createElement as h, useState } from "react";

const Jar = ({ className }) => h("svg", { className, viewBox: "0 0 16 16" }, h("rect", { x: 4, y: 3, width: 8, height: 10, fill: "currentColor" }));

export default definePlugin((chef) => {
  chef.styles(\`
    button { letter-spacing: 7px; }
    .shelf { color: rgb(1, 2, 3); }
    .dark .shelf, .shelf { animation: pulse 1s infinite; }
    @keyframes pulse { to { opacity: 0.9; } }
  \`);

  chef.page({
    id: "shelf",
    title: "Pantry",
    icon: Jar,
    sidebar: true,
    component({ path }) {
      const [jars, setJars] = useState(0);
      const missions = chef.useSnapshots().flatMap((snapshot) => snapshot.missions);

      return h("div", { className: "shelf" },
        h("h1", null, "Pantry shelf " + (path || "top")),
        h("p", null, missions.length + " missions"),
        h("button", { onClick: () => setJars(jars + 1) }, "Jars: " + jars),
        h("button", { onClick: () => chef.open({ type: "page", id: "shelf", path: "bottom" }) }, "Look down"));
    },
  });

  chef.page({ id: "cellar", title: "Cellar", sidebar: true, component() { throw new Error("The cellar flooded"); } });

  chef.missionTab({ id: "recipe", title: "Recipe", component: ({ mission }) => h("p", null, "Recipe for " + mission.name) });

  chef.missionTab({ id: "burnt", title: "Burnt", component() { throw new Error("The recipe burnt"); } });

  chef.button("composer", {
    id: "salt",
    label: "Add salt",
    icon: Jar,
    onPress: ({ draft, missionId, agentId }) =>
      draft.setText(draft.text + " with salt" + (missionId ? " for a mission" : agentId ? " for an agent" : "")),
  });

  chef.button("mission-header", {
    id: "count",
    label: "Count threads",
    icon: Jar,
    async onPress({ mission }) {
      const reply = await chef.request({ type: "thread", missionId: mission.id, threadId: mission.id, after: 0 });
      sessionStorage.setItem("counted", reply.type);
    },
  });
});
`;

test("a plug-in adds composer buttons, pages, mission tabs and styles, and turning it off closes them safely", async () => {
  test.setTimeout(240_000);
  await withPiDesktop(async (desktop, pi) => {
    const folder = await writePlugin(desktop.directory, {
      id: "pantry",
      name: "Pantry kit",
      app: pantry,
    });

    const { window } = await pi.launch();
    const main = window.getByRole("navigation", { name: "Main", exact: true });
    const tabs = window.getByRole("tablist", { name: "Open pages", exact: true });
    const panel = window.getByRole("tabpanel").first();
    const salt = window.getByRole("button", { name: "Add salt", exact: true });

    await window.emulateMedia({ reducedMotion: "reduce" });
    await createTeam(window);
    await openInstalled(window, "Plug-ins");
    await install(window, folder, "Pantry kit");
    await window.evaluate(() => {
      location.hash = "/";
    });

    const form = window.getByRole("form", { name: "New mission", exact: true });
    const prompt = form.getByLabel("Prompt", { exact: true });

    await prompt.fill("Soup");
    await salt.click();

    await expect(prompt).toHaveText("Soup with salt");

    await salt.press("Enter");

    await expect(prompt).toHaveText("Soup with salt with salt");
    await expect(prompt).toBeFocused();

    await choosePi(window, form);
    await desktop.screenshot(test.info().outputPath("composer-button.png"));
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);
    await expect(window.getByText("Fixture streamed reply.", { exact: true })).toBeVisible();

    const message = window.getByLabel("Message", { exact: true });

    await message.fill("More");
    await salt.click();

    await expect(message).toHaveText("More with salt for a mission");

    await window.getByRole("button", { name: "Count threads", exact: true }).click();

    await expect
      .poll(() => window.evaluate(() => sessionStorage.getItem("counted")))
      .toBe("thread-state");

    await openMissionTool(window, "Files");
    await missionSidebar(window).getByRole("tab", { name: "Burnt", exact: true }).click();

    await expect(
      missionSidebar(window).getByText("Burnt stopped working", { exact: true }),
    ).toBeVisible();

    await missionSidebar(window).getByRole("tab", { name: "Recipe", exact: true }).click();

    await expect(missionSidebar(window).getByText(/^Recipe for .+/)).toBeVisible();

    await desktop.screenshot(test.info().outputPath("mission-tab.png"));

    const snapshot = await request(window, { type: "snapshot" });

    if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");
    const { missions, bots } = snapshot.snapshot;
    const dev = bots.find((bot) => bot.name === "Dev")!;

    await window.evaluate((id) => {
      location.hash = `/agents/${id}`;
    }, dev.id);

    const chat = window.getByRole("form", { name: "Message Dev", exact: true });

    await chat.getByLabel("Message", { exact: true }).fill("Hello");
    await salt.click();

    await expect(chat.getByLabel("Message", { exact: true })).toHaveText(
      "Hello with salt for an agent",
    );

    await main.getByRole("link", { name: "Pantry", exact: true }).click();

    await expect(window).toHaveURL(/#\/plugins\/pantry\/shelf$/);
    await expect(panel.getByText(`${missions.length} missions`, { exact: true })).toBeVisible();

    await panel.getByRole("button", { name: "Jars: 0", exact: true }).click();
    await tabs.getByRole("tab", { name: "Dev", exact: true }).click();
    await tabs.getByRole("tab", { name: "Pantry", exact: true }).click();

    await expect(panel.getByRole("button", { name: "Jars: 1", exact: true })).toHaveCSS(
      "letter-spacing",
      "7px",
    );

    await expect(panel.locator(".shelf")).toHaveCSS("color", "rgb(1, 2, 3)");
    await expect(panel.locator(".shelf")).toHaveCSS("animation-name", "pantry--pulse");
    await expect(window.getByRole("button", { name: "Toggle sidebar" }).first()).toHaveCSS(
      "letter-spacing",
      "normal",
    );

    await panel.getByRole("button", { name: "Look down", exact: true }).click();

    await expect(panel.getByRole("heading", { name: "Pantry shelf bottom" })).toBeVisible();
    await expect(tabs.getByRole("tab", { name: "Pantry", exact: true })).toHaveCount(1);

    await window.reload();

    await expect(panel.getByRole("heading", { name: "Pantry shelf bottom" })).toBeVisible();
    await expect(tabs.getByRole("tab")).toHaveText(["Pantry"]);

    await main.getByRole("link", { name: "Cellar", exact: true }).click();

    await expect(panel.getByRole("heading", { name: "Cellar stopped working" })).toBeVisible();

    await panel.getByRole("button", { name: "Close tab", exact: true }).click();

    await expect(panel.getByRole("heading", { name: "Pantry shelf bottom" })).toBeVisible();

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missions[0]!.id);

    await openMissionTool(window, "Files");
    await missionSidebar(window).getByRole("tab", { name: "Recipe", exact: true }).click();
    await openInstalled(window, "Plug-ins");

    const row = window
      .getByRole("tabpanel")
      .getByRole("listitem")
      .filter({ hasText: "Pantry kit" });

    await expect(row).toContainText("The cellar flooded");

    await window.getByRole("switch", { name: "Enable Pantry kit", exact: true }).click();

    await expect(main.getByRole("link", { name: "Pantry", exact: true })).toHaveCount(0);

    await tabs.getByRole("tab", { name: missions[0]!.name, exact: true }).click();

    await expect(
      missionSidebar(window).getByRole("tab", { name: "Recipe", exact: true }),
    ).toHaveCount(0);

    await expect(missionSidebar(window).getByRole("tab", { name: "Activity" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await tabs.getByRole("tab", { name: "Plug-in page", exact: true }).click();

    await expect(panel.getByRole("heading", { name: "This plug-in is off" })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("plugin-page-off.png"));
    await panel.getByRole("button", { name: "Close tab", exact: true }).click();

    await expect(tabs.getByRole("tab", { name: "Plug-in page", exact: true })).toHaveCount(0);
  });
});

const taker = (name: string, more = "") => `
export default (chef) => {
  chef.press("desktop:app/Navigation#MainNavigation/Link[/drafts]", () => { sessionStorage.setItem("taken", "${name}"); });
  ${more}
};
`;

test("the user sees that two plug-ins change the same part, and chooses which one goes first", async () => {
  test.setTimeout(150_000);
  await withDesktop(async (desktop) => {
    const first = await writePlugin(desktop.directory, {
      id: "first",
      name: "First",
      app: taker("first"),
    });

    const second = await writePlugin(desktop.directory, {
      id: "second",
      name: "Second",
      app: taker("second", 'chef.globalStyles("h1 { letter-spacing: 7px; }");'),
    });

    const window = await desktop.launch();
    const drafts = window
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("link", { name: "Drafts", exact: true });

    const taken = () => window.evaluate(() => sessionStorage.getItem("taken"));

    await window.emulateMedia({ reducedMotion: "reduce" });
    await openInstalled(window, "Plug-ins");
    await install(window, first, "First");
    await install(window, second, "Second");

    const row = window
      .getByRole("tabpanel")
      .getByRole("listitem")
      .filter({ hasText: /^Second/ });

    await expect(row).toContainText("Changes the same part as First");
    await expect(window.getByRole("heading", { name: "Plug-ins", level: 1 })).toHaveCSS(
      "letter-spacing",
      "7px",
    );

    await window.evaluate(() => {
      location.hash = "/";
    });

    await drafts.click();

    await expect.poll(taken).toBe("first");

    await openInstalled(window, "Plug-ins");
    await window.getByRole("button", { name: "More plug-in actions", exact: true }).click();
    await window.getByRole("menuitem", { name: "Change order…", exact: true }).click();

    const dialog = window.getByRole("dialog", { name: "Order of plug-ins", exact: true });

    await dialog.getByRole("button", { name: "Move Second", exact: true }).press("ArrowUp");

    await expect(dialog.getByRole("listitem")).toHaveText(["Analytics", "Second", "First"]);

    await expect(dialog).toHaveCSS("opacity", "1");

    await desktop.screenshot(test.info().outputPath("plugin-order.png"));
    await dialog.getByRole("button", { name: "Save order", exact: true }).click();

    await expect(
      window.getByRole("switch", { name: /^Enable (First|Second)$/ }).first(),
    ).toHaveAccessibleName("Enable Second");

    await window.reload();
    await window.evaluate(() => {
      location.hash = "/";
    });

    await drafts.click();

    await expect.poll(taken).toBe("second");
  });
});

const shelf = (id: string) => `
import { createElement as h } from "react";

export default (chef) => {
  const page = (id, more) => chef.page({
    id,
    title: "${id} " + id,
    sidebar: "more",
    component: ({ path }) => h("a", { href: chef.href({ type: "page", id: "menu", path: "soup" }) }, "At ${id} " + id + " " + path),
    ...more,
  });

  page("menu", { address: "menu" });
  page("drafts", { address: "drafts" });
};
`;

test("a page takes an address of its own, unless Chef or an earlier plug-in has it", async () => {
  test.setTimeout(150_000);
  await withDesktop(async (desktop) => {
    const window = await desktop.launch();
    const main = window.getByRole("navigation", { name: "Main", exact: true });
    const panel = window.getByRole("tabpanel");

    await openInstalled(window, "Plug-ins");

    for (const id of ["first", "second"])
      await install(
        window,
        await writePlugin(desktop.directory, { id, name: id, app: shelf(id) }),
        id,
      );

    await window.evaluate(() => {
      location.hash = "/";
    });

    await main.getByRole("button", { name: "More", exact: true }).click();

    for (const [name, address] of [
      ["first menu", "/menu"],
      ["second menu", "/plugins/second/menu"],
      ["first drafts", "/plugins/first/drafts"],
    ] as const) {
      await main.getByRole("link", { name, exact: true }).click();

      await expect(panel.getByRole("link", { name: `At ${name}` })).toBeVisible();
      expect(new URL(window.url()).hash).toBe(`#${address}`);
    }

    await main.getByRole("link", { name: "first menu", exact: true }).click();
    await panel.getByRole("link", { name: "At first menu" }).click();

    await expect(window).toHaveURL(/#\/menu\/soup$/);
    await expect(panel.getByRole("link", { name: "At first menu soup" })).toBeVisible();
    await expect(window.getByRole("tab", { name: "first menu", exact: true })).toHaveCount(1);
  });
});

async function withRegistry(
  name: string,
  tarball: Buffer,
  run: (address: string) => Promise<void>,
): Promise<void> {
  const server = createServer((incoming, response) => {
    const address = `http://${incoming.headers.host}`;

    if (incoming.url?.endsWith(".tgz")) response.end(tarball);
    else if (incoming.url === `/${name}`)
      response.setHeader("content-type", "application/json").end(
        JSON.stringify({
          name,
          "dist-tags": { latest: "1.0.0" },
          versions: {
            "1.0.0": {
              name,
              version: "1.0.0",
              dist: {
                tarball: `${address}/${name}/-/${name}-1.0.0.tgz`,
                integrity: `sha512-${createHash("sha512").update(tarball).digest("base64")}`,
              },
            },
          },
        }),
      );
    else response.writeHead(404).end("{}");
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  // SAFETY: a TCP server that listens always has an AddressInfo.
  const { port } = server.address() as AddressInfo;

  try {
    await run(`http://127.0.0.1:${port}/`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test("a packed plug-in installs from npm", async () => {
  test.setTimeout(150_000);
  await withDesktop(async (desktop) => {
    const folder = await writePlugin(desktop.directory, { id: "jar", name: "Jar", app: pantry });
    const packed = path.join(desktop.directory, "packed");

    await mkdir(packed);
    await promisify(execFile)("npm", ["pack", "--pack-destination", packed], {
      cwd: folder,
      shell: process.platform === "win32",
    });

    const tarball = await readFile(path.join(packed, "chef-jar-1.0.0.tgz"));

    await withRegistry("chef-jar", tarball, async (registry) => {
      const window = await desktop.launch({
        npm_config_registry: registry,
        npm_config_cache: path.join(desktop.directory, "npm-cache"),
      });

      await openInstalled(window, "Plug-ins");
      await install(window, "npm:chef-jar", "Jar");
      await window.evaluate(() => {
        location.hash = "/plugins/jar/shelf";
      });

      await expect(window.getByRole("heading", { name: "Pantry shelf top" })).toBeVisible();
    });
  });
});
