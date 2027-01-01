import { type ChildProcess, execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { expect, test } from "@playwright/test";

import {
  type DesktopFixture,
  downloadedMarketplace,
  killTree,
  openInstalled,
  setApprovalMode,
  withDesktop,
} from "./desktop-fixture";
import { missionSidebar, openMissionTool } from "./mission-sidebar";
import { chooseModel, withModelDesktop } from "./model-fixture";
import {
  lastToolResult,
  lastUserText,
  messageText,
  type ModelReply,
  type ModelScript,
} from "./model-server";
import { withNpmRegistry } from "./npm-registry";
import { captureThemes, goTo, install } from "./plugin-fixture";
import { openAgentWork } from "./thinking";

const modules = path.resolve(__dirname, "../../../node_modules");

const relabel = (target: string, label: string) => `
import { definePlugin } from "@usechef/plugin-sdk/app";

export default definePlugin((chef) => {
  chef.element(${JSON.stringify(target)}, () => ({ children: ${JSON.stringify(label)} }));
});
`;

const bash = (command: string): ModelReply => ({
  toolCall: { name: "bash", arguments: { command } },
});

const pluginAuthor =
  (folder: string): ModelScript =>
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

  await withModelDesktop(async (desktop, fixture) => {
    const folder = path.join(desktop.directory, "cook-label");
    const source = path.join(folder, "src", "app.tsx");

    fixture.server.script("Rename the button", pluginAuthor(folder));

    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await setApprovalMode(window, "auto");
    await window.reload();
    await window.evaluate(() => {
      location.hash = "/";
    });

    const form = window.getByRole("form", { name: "New mission", exact: true });

    await chooseModel(window, form);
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

const decisionsAuthor =
  (folder: string): ModelScript =>
  (request, step) => {
    const seen = request.messages.map(messageText).join("\n");
    const skill = /read its file (.+build-plugin\/SKILL\.md) and follow it/.exec(seen)?.[1];
    const command = /`(node "[^"]+chef-plugin\.js")`/.exec(seen)?.[1];
    const examples = /"([^"]+plugin-sdk\/examples)"/.exec(seen)?.[1];
    const merge = `const fs = require("fs"), [to, from] = process.argv.slice(1).map((file) => JSON.parse(fs.readFileSync(file))); fs.writeFileSync(process.argv[1], JSON.stringify({ ...to, files: from.files }));`;

    if (step === 0) return { toolCall: { name: "read", arguments: { path: skill ?? "missing" } } };

    if (step === 1)
      return bash(
        [
          "set -e",
          `${command} new "${folder}" --part app --part daemon`,
          `cp -R "${examples}/agent-tool/src" "${examples}/agent-tool/skills" "${folder}/"`,
          `node -e '${merge}' "${folder}/package.json" "${examples}/agent-tool/package.json"`,
          `ln -s "${modules}" "${folder}/node_modules"`,
          `${command} check "${folder}"`,
          `${command} build "${folder}"`,
        ].join("\n"),
      );

    return step === 2
      ? { text: `Add this folder to try it:\n\n${folder}\n\n${lastToolResult(request)}` }
      : undefined;
  };

const decisionsUser: ModelScript = (request, step) => {
  const seen = request.messages.map(messageText).join("\n");

  if (step > 0) return { text: "Noted." };

  return seen.includes("skills/decision-log/SKILL.md")
    ? {
        toolCall: {
          name: "record_decision",
          arguments: { text: "Dates use Temporal", reason: "It is in the standard" },
        },
      }
    : { text: "I don't know the decision-log skill." };
};

test("Create a plug-in fills in the request and sends nothing, and what the agent builds from an example gives other agents a tool and a skill", async () => {
  test.skip(process.platform === "win32", "The agent's script needs a POSIX shell.");
  test.setTimeout(240_000);

  await withModelDesktop(async (desktop, fixture) => {
    const folder = path.join(desktop.directory, "My plug-ins", "decisions");

    fixture.server.script("Build a Chef plug-in that gives agents a tool", decisionsAuthor(folder));
    fixture.server.script("Use Temporal for dates", decisionsUser);

    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await setApprovalMode(window, "auto");
    await window.reload();
    await window.evaluate(() => {
      location.hash = "/";
    });

    await openInstalled(window, "Skills");
    await window.getByRole("switch", { name: "Enable build-plugin", exact: true }).click();
    await window
      .getByRole("navigation", { name: "Marketplace", exact: true })
      .getByRole("link", { name: "Plug-ins", exact: true })
      .click();

    await window.getByRole("tab", { name: /^Installed/ }).click();

    await expect(window.getByText("No plug-ins yet.", { exact: false })).toBeVisible();

    await window.getByRole("button", { name: "Create a plug-in", exact: true }).click();

    const dialog = window.getByRole("dialog", { name: "Create a plug-in", exact: true });
    const idea = (name: RegExp) => dialog.getByRole("button", { name });

    await expect(idea(/^Decision log/)).toBeDisabled();

    await dialog.getByRole("button", { name: "Turn on", exact: true }).click();

    await expect(idea(/^Decision log/)).toBeEnabled();

    await desktop.screenshot(test.info().outputPath("create-plugin.png"));
    await idea(/^Something else/).click();

    const form = window.getByRole("form", { name: "New mission", exact: true });
    const prompt = form.getByLabel("Prompt", { exact: true });

    await expect(prompt).toHaveText("build-plugin skill Build a Chef plug-in that ");
    await expect(prompt).toBeFocused();

    await openInstalled(window, "Plug-ins");
    await window.getByRole("button", { name: "Create a plug-in", exact: true }).click();
    await idea(/^Decision log/).press("Enter");

    await expect(prompt).toHaveText(
      /^build-plugin skill Build a Chef plug-in that gives agents a tool/,
    );

    await expect(prompt).toBeFocused();

    await desktop.screenshot(test.info().outputPath("create-plugin-composer.png"));
    await chooseModel(window, form);

    const reply = await window.evaluate(() => globalThis.window.chef.request({ type: "snapshot" }));

    expect(reply.type === "snapshot" && reply.snapshot.missions).toEqual([]);
    expect(fixture.server.requests.filter(({ kind }) => kind === "conversation")).toEqual([]);

    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByText(/It works, and overrides nothing\./).last()).toBeVisible({
      timeout: 60_000,
    });

    await openInstalled(window, "Plug-ins");

    await expect(window.getByText("No plug-ins yet.", { exact: false })).toBeVisible();

    await install(window, folder, "Decisions");
    await window.evaluate(() => {
      location.hash = "/";
    });

    await chooseModel(window, form);
    await prompt.fill("Use Temporal for dates");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await openAgentWork(window);

    await expect(
      window.getByText('Recorded "Dates use Temporal". Decisions so far: 1.', { exact: true }),
    ).toBeVisible({ timeout: 30_000 });

    await window
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("link", { name: "Decisions", exact: true })
      .click();

    await expect(window.getByText("Dates use Temporal", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("decisions-page.png"));
  });
});

test("each example the skill offers does its job in Chef", async () => {
  test.setTimeout(300_000);

  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script("Keep the soup warm", () => ({
      text: "Stirring.",
      end: "hangUntilAborted",
    }));

    const { window } = await fixture.launch();
    const sdk = path.join(await resources(desktop), "plugin-sdk");
    const run = promisify(execFile);

    await window.emulateMedia({ reducedMotion: "reduce" });
    await openInstalled(window, "Plug-ins");

    const add = async (example: string, part: string, name: string) => {
      const { name: id, ext } = path.parse(example);
      const folder = path.join(desktop.directory, id);
      const command = path.join(sdk, "bin", "chef-plugin.js");

      await run("node", [command, "new", folder, "--part", part]);
      await copyFile(
        path.join(sdk, "examples", example),
        path.join(folder, "src", `${part}${ext}`),
      );

      await symlink(modules, path.join(folder, "node_modules"), "junction");
      await run("node", [command, "build", folder]);
      await install(window, folder, name);
    };

    for (const [example, part, name] of [
      ["page.tsx", "app", "Page"],
      ["mission-tab.tsx", "app", "Mission Tab"],
      ["button.tsx", "app", "Button"],
      ["pins.tsx", "app", "Pins"],
      ["confirmation.tsx", "app", "Confirmation"],
      ["look.tsx", "app", "Look"],
      ["mission-rule.ts", "daemon", "Mission Rule"],
    ] as const)
      await add(example, part, name);

    await expect(window.locator("html")).toHaveCSS("--fluid-accent", "#c2632d");

    await window.evaluate(() => {
      location.hash = "/";
    });

    const form = window.getByRole("form", { name: "New mission", exact: true });
    const prompt = form.getByLabel("Prompt", { exact: true });

    await chooseModel(window, form);
    await prompt.fill("Change production");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(
      window
        .getByText(/Mission Rule stopped this: Ask the team before you change production/)
        .first(),
    ).toBeVisible();

    await prompt.fill("Keep the soup warm");
    await form.getByRole("button", { name: "Add my checklist", exact: true }).click();

    await expect(prompt).toContainText("List what you left out");

    await desktop.screenshot(test.info().outputPath("example-button.png"));
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByText("Stirring.", { exact: true })).toBeVisible({
      timeout: 30_000,
    });

    const sent = fixture.server.requests.findLast(({ kind }) => kind === "conversation");

    expect(sent && lastUserText(sent)).toContain("Run the tests before you finish.");

    const stop = window.getByRole("button", { name: "Stop agent", exact: true });
    const question = window.getByRole("alertdialog", { name: "Stop the agent?", exact: true });

    await stop.click();
    await question.getByRole("button", { name: "Keep working", exact: true }).click();

    await expect(question).toHaveCount(0);
    await expect(stop).toBeVisible();

    const main = window.getByRole("navigation", { name: "Main", exact: true });
    const pinned = main.getByRole("group", { name: "Pinned", exact: true });

    await expect(pinned).toContainText("Pin a mission from its menu to keep it here.");

    await main.locator('[data-selection-key^="mission:"]').click({ button: "right" });
    await window.getByRole("menuitem", { name: "Pin or unpin", exact: true }).click();

    await expect(pinned.getByRole("link")).toHaveCount(1);
    await expect(main.locator('[data-selection-key^="mission:"]')).toHaveAccessibleDescription(
      /Pin: Pinned$/,
    );

    await desktop.screenshot(test.info().outputPath("example-pins.png"));

    await openMissionTool(window, "Files");
    await missionSidebar(window).getByRole("tab", { name: "Branches", exact: true }).click();

    await expect(
      missionSidebar(window).getByText("This mission has no branch yet.", { exact: true }),
    ).toBeVisible();

    await window
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("link", { name: "Board", exact: true })
      .click();

    const working = window.getByRole("region", { name: "Working", exact: true });

    await expect(working.getByRole("link")).toHaveCount(1);

    await desktop.screenshot(test.info().outputPath("example-page.png"));
    await working.getByRole("link").click();
    await stop.click();
    await desktop.screenshot(test.info().outputPath("example-confirmation.png"));
    await question.getByRole("button", { name: "Stop", exact: true }).click();

    await expect(stop).toHaveCount(0);

    const mission = new URL(window.url()).hash;

    await openInstalled(window, "Plug-ins");
    await add("areas.tsx", "app", "Areas");
    await window.getByRole("switch", { name: "Enable Look", exact: true }).click();
    await goTo(window, mission);

    const active = window.getByRole("navigation", { name: "Active missions", exact: true });
    const details = window.getByRole("button", { name: "Details", exact: true });

    await expect(active).toContainText("Nothing is running.");
    await expect(main).toHaveCount(0);

    await expect(details).toHaveAttribute("aria-expanded", "true");
    await expect(missionSidebar(window)).toBeVisible();

    await details.click();

    await expect(details).toHaveAttribute("aria-expanded", "false");
    await expect(missionSidebar(window)).toHaveCount(0);

    await captureThemes(window, desktop, "example-areas");
    await window.getByRole("button", { name: "Show everything", exact: true }).click();

    await expect(main).toBeVisible();

    await goTo(window, "/");

    await expect(window.getByText("Nothing needs you.", { exact: true })).toBeVisible();
    await expect(prompt).toBeVisible();

    await captureThemes(window, desktop, "example-home");
  });
});

const jar = (more = "") => `
import { definePlugin } from "@usechef/plugin-sdk/app";

export default definePlugin((chef) => {
  chef.press("desktop:app/NavigationView#MainNavigationView/Link[/drafts]", (next) => next());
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
    { ...entry, example: true },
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

      await expect(panel.getByText("Example", { exact: true })).toHaveCount(1);

      await panel.getByRole("link", { name: "Jar", exact: true }).click();

      await expect(panel.getByText("Example", { exact: true })).toBeVisible();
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

test("a plug-in made with the command installs from Git once it is built, and from its npmjs.com link", async () => {
  test.setTimeout(200_000);
  await withDesktop((desktop) =>
    withNpmRegistry(desktop.directory, async (registry) => {
      const folder = path.join(desktop.directory, "chef-ladle");
      const link = "https://git.example.com/ada/chef-ladle.git";
      const run = promisify(execFile);

      const git = (...args: ReadonlyArray<string>) =>
        run("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.com", ...args], {
          cwd: folder,
        });

      const window = await desktop.launch({
        ...registry.environment,
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: `url.${folder}.insteadOf`,
        GIT_CONFIG_VALUE_0: link,
      });

      const command = path.join(await resources(desktop), "plugin-sdk", "bin", "chef-plugin.js");

      const file = path.join(folder, "package.json");

      await run("node", [command, "new", folder]);

      const { devDependencies: _notInTheRegistry, ...manifest } = JSON.parse(
        await readFile(file, "utf8"),
      );

      await writeFile(file, JSON.stringify(manifest));
      await git("init", "--quiet");
      await git("add", ".");
      await git("commit", "--quiet", "--message=Start");

      await window.emulateMedia({ reducedMotion: "reduce" });
      await openInstalled(window, "Plug-ins");
      await window.getByRole("button", { name: "Add plug-in", exact: true }).click();

      const form = window.getByRole("form", { name: "Add a plug-in", exact: true });
      const enabled = window.getByRole("switch", { name: "Enable Ladle", exact: true });

      await form.getByLabel("Source", { exact: true }).fill(link);
      await form.getByRole("button", { name: "Install", exact: true }).click();

      await expect(form.getByText(/published it without its built code/)).toBeVisible({
        timeout: 60_000,
      });

      await desktop.screenshot(test.info().outputPath("unbuilt-plugin.png"));
      await symlink(modules, path.join(folder, "node_modules"), "junction");
      await run("node", [command, "build", folder]);
      await rm(path.join(folder, "node_modules"));
      await git("add", ".");
      await git("commit", "--quiet", "--message=Build");
      await form.getByRole("button", { name: "Install", exact: true }).click();

      await expect(enabled).toBeChecked({ timeout: 60_000 });

      await window.getByRole("button", { name: "More actions for Ladle", exact: true }).click();
      await window.getByRole("menuitem", { name: "Remove…", exact: true }).click();
      await window.getByRole("button", { name: "Remove", exact: true }).click();

      await expect(enabled).toHaveCount(0);

      await registry.publish(await writeJar(desktop.directory, "1.0.0"));
      await window.getByRole("button", { name: "Add plug-in", exact: true }).click();
      await form
        .getByLabel("Source", { exact: true })
        .fill("https://www.npmjs.com/package/chef-jar?activeTab=versions");

      await form.getByRole("button", { name: "Install", exact: true }).click();

      await expect(window.getByText("Installed chef-jar", { exact: true })).toBeVisible({
        timeout: 60_000,
      });

      await expect(window.getByRole("switch", { name: "Enable Jar", exact: true })).toBeChecked();
    }),
  );
});
