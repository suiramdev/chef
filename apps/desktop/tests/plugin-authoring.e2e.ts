import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import {
  type DesktopFixture,
  downloadedMarketplace,
  killTree,
  openInstalled,
  setApprovalMode,
  withDesktop,
} from "./desktop-fixture";
import { withNpmRegistry } from "./npm-registry";
import { choosePi, withPiDesktop } from "./pi-fixture";
import { lastToolResult, messageText, type PiReply, type PiScript } from "./pi-model-server";
import { install } from "./plugin-fixture";

const modules = path.resolve(__dirname, "../../../node_modules");

const relabel = (target: string, label: string) => `
import { definePlugin } from "@chef/plugin-sdk/app";

export default definePlugin((chef) => {
  chef.element(${JSON.stringify(target)}, () => ({ children: ${JSON.stringify(label)} }));
});
`;

const bash = (command: string): PiReply => ({
  toolCall: { name: "bash", arguments: { command } },
});

const pluginAuthor =
  (folder: string): PiScript =>
  (request, step) => {
    const seen = request.messages.map(messageText).join("\n");
    const command = /`(node "[^"]+chef-plugin\.js")`/.exec(seen)?.[1];
    const target = /^(desktop:\S+Button\[Add plug-in\]@\w+)$/m.exec(seen)?.[1];
    const skill = /<location>([^<]+build-plugin\/SKILL\.md)<\/location>/.exec(seen)?.[1];

    if (step === 0) return { toolCall: { name: "read", arguments: { path: skill ?? "missing" } } };

    if (step === 1) return bash(`${command} find "add plug-in"`);

    if (step === 2)
      return bash(
        [
          "set -e",
          `${command} new "${folder}"`,
          `ln -s "${modules}" "${folder}/node_modules"`,
          `cat > "${folder}/src/app.tsx" <<'EOF'${relabel(target ?? "missing", "Cook up a plug-in")}EOF`,
          `${command} check "${folder}"`,
          `${command} build "${folder}"`,
        ].join("\n"),
      );

    return step === 3
      ? { text: `Add ${folder} to try it. The check said: ${lastToolResult(request)}` }
      : undefined;
  };

const resources = (desktop: DesktopFixture) =>
  desktop.application().evaluate(() => process.resourcesPath);

test("an agent builds a change to a button Chef didn't prepare, only the user turns it on, and each edit reaches the open interface", async () => {
  test.skip(process.platform === "win32", "The agent's script needs a POSIX shell.");
  test.setTimeout(240_000);

  let dev: ChildProcess | undefined;

  await withPiDesktop(async (desktop, pi) => {
    const folder = path.join(desktop.directory, "cook-label");
    const source = path.join(folder, "src", "app.tsx");

    pi.server.script("Rename the button", pluginAuthor(folder));

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await setApprovalMode(window, "auto");
    await window.reload();
    await window.evaluate(() => {
      location.hash = "/";
    });

    const form = window.getByRole("form", { name: "New mission", exact: true });

    await choosePi(window, form);
    await form.getByLabel("Prompt", { exact: true }).fill("Rename the button that adds plug-ins");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByText(/All its overrides work\./).last()).toBeVisible({
      timeout: 60_000,
    });

    await desktop.screenshot(test.info().outputPath("agent-builds-plugin.png"));
    await openInstalled(window, "Plug-ins");

    await expect(window.getByText("No plug-ins yet.", { exact: false })).toBeVisible();

    await install(window, folder, "Cook Label");

    const button = (name: string) => window.getByRole("button", { name, exact: true }).first();

    await expect(button("Cook up a plug-in")).toBeVisible();

    const target = /desktop:[^"]+/.exec(await readFile(source, "utf8"))?.[0] ?? "";

    dev = spawn(
      "node",
      [path.join(await resources(desktop), "plugin-sdk", "bin", "chef-plugin.js"), "dev", folder],
      { stdio: ["ignore", "pipe", "inherit"] },
    );

    await once(dev.stdout!, "data");
    await writeFile(source, relabel(target, "Bake a plug-in"));

    await expect(button("Bake a plug-in")).toBeVisible({ timeout: 15_000 });

    await writeFile(source, `throw new Error("The oven is cold");`);

    await expect(window.getByText("Cook Label didn’t reload", { exact: true })).toBeVisible({
      timeout: 15_000,
    });

    await expect(button("Bake a plug-in")).toBeVisible();

    await desktop.screenshot(test.info().outputPath("plugin-did-not-reload.png"));
    await writeFile(source, relabel(target, "Serve a plug-in"));

    await expect(button("Serve a plug-in")).toBeVisible({ timeout: 15_000 });

    killTree(dev);
  }).finally(() => dev && killTree(dev));
});

const jar = (more = "") => `
import { definePlugin } from "@chef/plugin-sdk/app";

export default definePlugin((chef) => {
  chef.press("desktop:app/Navigation#MainNavigation/Link[/drafts]", (next) => next());
  ${more}
});
`;

async function writeJar(directory: string, version: string) {
  const second = version === "2.0.0";
  const folder = path.join(directory, `jar-${version}`);

  await mkdir(path.join(folder, "dist"), { recursive: true });
  await writeFile(
    path.join(folder, "package.json"),
    JSON.stringify({
      name: "chef-jar",
      version,
      type: "module",
      scripts: { postinstall: "node dist/ran.js" },
      chef: {
        id: "jar",
        name: "Jar",
        sdk: "^0.1.0",
        app: "dist/app.js",
        daemon: second ? "dist/daemon.js" : undefined,
      },
    }),
  );

  await writeFile(
    path.join(folder, "dist", "app.js"),
    jar(
      second
        ? 'chef.component("desktop:app/Navigation#Navigation", ({ Original, props }) => Original(props));'
        : "",
    ),
  );

  await writeFile(
    path.join(folder, "dist", "ran.js"),
    `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(path.join(directory, `ran-${version}`))}, "");`,
  );

  await writeFile(
    path.join(folder, "dist", "daemon.js"),
    'export default (chef) => { chef.operation("mission.start", (next, mission) => next(mission)); };',
  );

  return folder;
}

async function listChefPlugins(dataDirectory: string): Promise<void> {
  const file = path.join(downloadedMarketplace(dataDirectory), "catalog.json");
  const listing = JSON.parse(await readFile(file, "utf8"));

  const entry = {
    slug: "chef-jar",
    name: "Jar",
    summary: "Keeps things in a jar",
    description: "A test plug-in that watches the Drafts link.",
    author: "Chef",
    license: "MIT",
    source: "npm:chef-jar",
    parts: ["app"],
    sdk: "^0.1.0",
  };

  listing.chefPlugins = [
    entry,
    { ...entry, slug: "chef-future", name: "Future jar", source: "npm:chef-future", sdk: "^9.0.0" },
  ];

  await writeFile(file, JSON.stringify(listing));
}

test("the Marketplace lists the Chef plug-ins this version runs, shows what an update changes, and leaves a new part off", async () => {
  test.setTimeout(200_000);
  await withDesktop((desktop) =>
    withNpmRegistry(desktop.directory, async (registry) => {
      await listChefPlugins(desktop.dataDirectory);
      await registry.publish(await writeJar(desktop.directory, "1.0.0"));

      const window = await desktop.launch(registry.environment);
      const panel = window.getByRole("tabpanel").first();

      await window.emulateMedia({ reducedMotion: "reduce" });
      await openInstalled(window, "Plug-ins");
      await window.getByRole("tab", { name: "Browse", exact: true }).click();

      await expect(panel.getByRole("link", { name: "Jar", exact: true })).toBeVisible();
      await expect(panel.getByRole("link", { name: "Future jar", exact: true })).toHaveCount(0);

      await panel.getByRole("link", { name: "Jar", exact: true }).click();

      await expect(panel.getByText("Chef’s interface", { exact: true })).toBeVisible();

      await panel.getByRole("button", { name: "Install", exact: true }).click();

      const enabled = panel.getByRole("switch", { name: "Enable Jar", exact: true });

      await expect(enabled).toBeChecked({ timeout: 30_000 });

      await desktop.screenshot(test.info().outputPath("marketplace-chef-plugin.png"));

      await registry.publish(await writeJar(desktop.directory, "2.0.0"));
      await window
        .getByRole("navigation", { name: "Marketplace", exact: true })
        .getByRole("link", { name: "Plug-ins", exact: true })
        .click();

      await window.getByRole("tab", { name: /^Installed/ }).click();
      await panel.getByRole("button", { name: /Check now$|^Check for updates$/ }).click();
      await panel.getByRole("button", { name: "Update", exact: true }).click();

      await expect
        .poll(
          () => existsSync(path.join(desktop.dataDirectory, "profile", "plugins-starting")),
          "a check that changes nothing still tells Chef that plug-ins started",
        )
        .toBe(false);

      const dialog = window.getByRole("dialog", { name: "Update Jar?", exact: true });

      await expect(dialog.getByText("1.0.0 → 2.0.0", { exact: true })).toBeVisible({
        timeout: 30_000,
      });

      await expect(
        dialog.getByText(/^Adds a part that runs in Chef’s local service/),
      ).toBeVisible();

      await expect(dialog.getByRole("listitem").filter({ hasText: "New" })).toHaveText([
        "desktop:app/Navigation#NavigationNew",
        "mission.startNew",
      ]);

      expect(existsSync(path.join(desktop.directory, "ran-1.0.0"))).toBe(true);
      expect(existsSync(path.join(desktop.directory, "ran-2.0.0"))).toBe(false);

      await desktop.screenshot(test.info().outputPath("plugin-update.png"));
      await dialog.getByRole("button", { name: "Update", exact: true }).click();

      const row = panel.getByRole("listitem").filter({ hasText: "Jar" });

      await expect(row).toContainText("New and off: its part in Chef’s local service", {
        timeout: 30_000,
      });

      await expect(enabled).toBeChecked();

      await desktop.screenshot(test.info().outputPath("plugin-new-part.png"));
      await row.getByRole("button", { name: "Turn on the new part of Jar", exact: true }).click();

      await expect(row).toContainText("Interface · Local service · npm · 2.0.0");
    }),
  );
});
