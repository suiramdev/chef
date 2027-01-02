import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, type Page, test } from "@playwright/test";

import { openInstalled } from "./desktop-fixture";
import { missionSidebar, openMissionTool } from "./mission-sidebar";
import { withNpmRegistry } from "./npm-registry";
import { withPiDesktop } from "./pi-fixture";
import { lastToolResult, type PiModelServer } from "./pi-model-server";
import { install, writePlugin } from "./plugin-fixture";
import { type Server, standaloneServer, startRemoteMission } from "./server-fixture";
import { openAgentWork } from "./thinking";

declare global {
  var loadedFrom: ReadonlyArray<string> | undefined;
}

const app = (loadedFrom: string) => `
import { definePlugin } from "@usechef/plugin-sdk/app";
import { Button } from "@usechef/ui/components/button";
import { createElement as h, useEffect, useState } from "react";

globalThis.loadedFrom = [...(globalThis.loadedFrom ?? []), ${JSON.stringify(loadedFrom)}];

export default definePlugin((chef) => {
  chef.styles(\`
    .pot { display: grid; gap: 12px; justify-items: start; padding: 16px; }
    .pot-card { display: flex; gap: 12px; padding: 12px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--card); }
    .pot-card span { color: var(--muted-foreground); }
  \`);

  const useTotal = (connect) => {
    const [total, setTotal] = useState("cold");
    useEffect(() => connect().on("stirred", (event) => setTotal(event.total)), []);
    return total;
  };

  chef.page({
    id: "pot",
    title: "Pot",
    sidebar: true,
    component() {
      return h("div", { className: "pot" }, h("h1", null, "Pot: " + useTotal(() => chef)));
    },
  });

  chef.missionTab({
    id: "pot",
    title: "Pot",
    component({ mission }) {
      const total = useTotal(() => chef.server(mission.id));
      const [answer, setAnswer] = useState("nothing yet");
      const stir = () => {
        const server = chef.server(mission.id);
        chef.call("stir", { by: 1, id: server.idThere(mission.id) }).then(
          (reply) => setAnswer(JSON.stringify(reply) + " same mission: " + (server.idHere(reply.id) === mission.id)),
          (cause) => setAnswer(cause.message),
        );
      };

      return h("div", { className: "pot" },
        h("p", null, "Total: " + total),
        h("p", { role: "note" }, answer),
        h(Button, { onClick: stir }, "Stir"));
    },
  });

  chef.toolCard({
    tool: "stir_pot",
    component: ({ call }) => h("div", { className: "pot-card" },
      h("strong", null, "Stir by " + call.input.by), h("span", null, call.status + (call.output ? " · " + call.output : ""))),
  });

  chef.button("mission-header", {
    id: "season",
    label: "Season",
    icon: ({ className }) => h("svg", { className, viewBox: "0 0 16 16" }, h("circle", { cx: 8, cy: 8, r: 4, fill: "currentColor" })),
    onPress: () => chef.call("stir", { by: 1 }).then(() => undefined),
  });
});
`;

const daemon = (version: string) => `
import { definePlugin } from "@usechef/plugin-sdk/daemon";

export default definePlugin((chef) => {
  let total = 0;
  chef.method("stir", ({ by, id }) => {
    total += by;
    chef.emit("stirred", { total, id });
    return { from: ${JSON.stringify(version)}, total, id };
  });
});
`;

const extension = `
import { connectToChef } from "@usechef/plugin-sdk/pi";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  const chef = connectToChef("pot");

  pi.registerTool({
    name: "stir_pot",
    label: "Stir the pot",
    description: "Stir the pot.",
    parameters: { type: "object", properties: { by: { type: "number" } }, required: ["by"] },
    async execute(_id, params: { by: number }) {
      const { total } = await chef.call("stir", { by: params.by }) as { total: number };

      return { content: [{ type: "text", text: "Stirred " + total + " times" }], details: undefined };
    },
  });
}
`;

async function writePot(
  directory: string,
  version: string,
  loadedFrom: string,
  id = "pot",
): Promise<string> {
  const folder = path.join(directory, `${id}-${version}`);

  await mkdir(folder, { recursive: true });
  await writeFile(
    path.join(folder, "package.json"),
    JSON.stringify({
      name: `chef-${id}`,
      version,
      type: "module",
      pi: id === "pot" ? { extensions: ["./stir.ts"] } : undefined,
      chef: { id, name: "Pot", sdk: "^0.1.0", app: "app.js", daemon: "daemon.js" },
    }),
  );

  await writeFile(path.join(folder, "app.js"), app(loadedFrom));
  await writeFile(path.join(folder, "daemon.js"), daemon(version));
  await writeFile(path.join(folder, "stir.ts"), extension);

  return folder;
}

const stirOnce = (server: PiModelServer) =>
  server.script(/Stir the pot|Stir again/, (request) => {
    const result = lastToolResult(request);

    return result === undefined
      ? { chunks: [{ hold: "stir" }], toolCall: { name: "stir_pot", arguments: { by: 3 } } }
      : { text: `The tool said: ${result}` };
  });

const goTo = (window: Page, hash: string) =>
  window.evaluate((value) => {
    location.hash = value;
  }, hash);

const captureThemes = async (
  window: Page,
  desktop: { screenshot(destination: string): Promise<void> },
  name: string,
) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await window.emulateMedia({ reducedMotion: "reduce", colorScheme });

    await expect(window.locator("html")).toHaveClass(
      colorScheme === "dark" ? /(^|\s)dark(\s|$)/ : /^(?!.*\bdark\b)/,
    );

    await desktop.screenshot(test.info().outputPath(`${name}-${colorScheme}.png`));
  }

  await window.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
};

test("one package's Pi tool updates its open page through its daemon part, and draws its own card", async () => {
  test.setTimeout(180_000);
  await withPiDesktop(async (desktop, pi) => {
    const folder = await writePot(desktop.directory, "1.0.0", "here");

    stirOnce(pi.server);

    const { window } = await pi.launch();
    const transcript = window.getByRole("log", { name: "Messages", exact: true });

    await window.emulateMedia({ reducedMotion: "reduce" });
    await openInstalled(window, "Plug-ins");
    await install(window, folder, "Pot");

    await expect(
      window.getByRole("switch", { name: "Enable Pot (Pi extension)", exact: true }),
    ).toBeChecked();

    await goTo(window, "/");
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await form.getByLabel("Prompt", { exact: true }).fill("Stir the pot");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);

    const mission = new URL(window.url()).hash.slice(1);

    await goTo(window, "/plugins/pot/pot");

    await expect(window.getByRole("heading", { name: "Pot: cold" })).toBeVisible();

    pi.server.release("stir");

    await expect(window.getByRole("heading", { name: "Pot: 3" })).toBeVisible();

    await goTo(window, mission);
    const work = await openAgentWork(window);
    const card = work.getByRole("region", { name: "Pot: stir_pot", exact: true });

    await expect(card).toHaveText("Stir by 3completed · Stirred 3 times");
    await expect(transcript.getByText("The tool said: Stirred 3 times")).toBeVisible();

    await captureThemes(window, desktop, "tool-card");

    await openInstalled(window, "Plug-ins");
    await window.getByRole("switch", { name: "Enable Pot", exact: true }).click();
    await goTo(window, mission);

    await expect(transcript.getByText("The tool said: Stirred 3 times")).toBeVisible();
    await expect(card).toHaveCount(0);

    const chat = window.getByRole("form", { name: "Send message", exact: true });

    await chat.getByLabel("Message", { exact: true }).fill("Stir again");
    await chat.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(
      transcript.getByText("The tool said: Pot isn’t available. It’s off."),
    ).toBeVisible();
  });
});

async function pair(window: Page, server: Server, name: string): Promise<string> {
  const pairing = await server.pair();

  const added = await window.evaluate((input) => globalThis.window.chef.addServer(input), {
    address: pairing.url,
    code: pairing.code,
    name,
  });

  return added.id;
}

const ask = (window: Page, serverId: string, command: Command): Promise<Reply | string> =>
  window.evaluate(
    ([id, value]) =>
      globalThis.window.chef.requestServer(id, value).catch((cause: Error) => cause.message),
    [serverId, command] as const,
  );

test("with servers on different versions, each mission talks to its own server, and no server's code runs here", async () => {
  test.setTimeout(300_000);
  await withPiDesktop(async (desktop, pi) => {
    const jar = await writePlugin(desktop.directory, {
      id: "jar",
      name: "Jar",
      app: `
        globalThis.loadedFrom = [...(globalThis.loadedFrom ?? []), "npm"];
        export default () => {};
      `,
    });

    await withNpmRegistry(desktop.directory, async (registry) => {
      await registry.publish(jar);
      const npm = registry.environment;

      const kitchenDirectory = path.join(desktop.directory, "kitchen");
      const pantryDirectory = path.join(desktop.directory, "pantry");
      const kitchen = await standaloneServer(kitchenDirectory, pi.server);
      const pantry = await standaloneServer(pantryDirectory, pi.server, npm);

      const use = async () => {
        await Promise.all([kitchen.start(), pantry.start()]);
        await kitchen.request({
          type: "install-pi-package",
          source: await writePot(kitchenDirectory, "1.0.0", "kitchen"),
        });

        await kitchen.request({
          type: "install-pi-package",
          source: await writePot(kitchenDirectory, "1.0.0", "kitchen", "lid"),
        });

        await pantry.request({ type: "install-pi-package", source: "npm:chef-jar" });
        const [served] = (await readdir(pantryDirectory, { recursive: true })).filter((file) =>
          file.endsWith(path.join("chef-jar", "dist", "app.js")),
        );

        await writeFile(
          path.join(pantryDirectory, served!),
          `globalThis.loadedFrom = ["pantry"]; export default () => {};`,
        );

        const onKitchen = await startRemoteMission(kitchen, "Kitchen soup", "Make a soup.");
        const onPantry = await startRemoteMission(pantry, "Pantry jam", "Make jam.");
        const { window } = await pi.launch(npm);
        const loadedFrom = () => window.evaluate(() => globalThis.loadedFrom);

        await window.emulateMedia({ reducedMotion: "reduce" });
        await desktop.resize(1440, 900);
        await openInstalled(window, "Plug-ins");
        await install(window, await writePot(desktop.directory, "2.0.0", "here"), "Pot");

        const kitchenId = await pair(window, kitchen, "Kitchen");
        const pantryId = await pair(window, pantry, "Pantry");
        const sidebar = missionSidebar(window);
        const answer = sidebar.getByRole("note");
        const notice = sidebar.getByRole("status").filter({ hasText: "isn’t available on" });

        const open = async (mission: string) => {
          await goTo(window, `/missions/${mission}`);
          await openMissionTool(window, "Files");
          await sidebar.getByRole("tab", { name: "Pot", exact: true }).click();
        };

        const stir = () => sidebar.getByRole("button", { name: "Stir", exact: true }).click();

        await open(`${kitchenId}~${onKitchen}`);

        await expect(notice).toContainText("Pot isn’t available on Kitchen");
        await expect(notice).toContainText(
          "Its version there, 1.0.0, doesn’t work with version 2.0.0 here.",
        );

        await stir();

        await expect(answer).toContainText("On Kitchen: Pot isn’t available.");

        await captureThemes(window, desktop, "incompatible-server");
        await window.getByRole("button", { name: "Season", exact: true }).click();

        await expect(window.getByText("Pot can’t do this", { exact: true })).toBeVisible();

        await open(`${pantryId}~${onPantry}`);

        await expect(notice).toContainText("Pot isn’t available on Pantry");
        await expect(notice).toContainText("It isn’t installed.");

        const source = await writePot(pantryDirectory, "2.1.0", "pantry");

        await pantry.request({ type: "install-pi-package", source });

        await expect(notice).toHaveCount(0);

        await stir();

        await expect(answer).toHaveText(
          `${JSON.stringify({ from: "2.1.0", total: 1, id: onPantry })} same mission: true`,
        );

        await expect(sidebar.getByText("Total: 1", { exact: true })).toBeVisible();

        await goTo(window, "/");
        const form = window.getByRole("form", { name: "New mission", exact: true });

        await form.getByLabel("Prompt", { exact: true }).fill("Plan a picnic");
        await form.getByRole("button", { name: "Start mission", exact: true }).click();

        await expect(window).toHaveURL(/#\/missions\//);

        await open(new URL(window.url()).hash.split("/").at(-1)!);
        await stir();

        await expect(answer).toContainText('{"from":"2.0.0","total":1');
        await expect(notice).toHaveCount(0);

        await open(`${pantryId}~${onPantry}`);

        await expect(notice).toHaveCount(0);

        await pantry.request({ type: "set-plugin-enabled", id: "pot", enabled: false });

        await expect(notice).toContainText("It’s off.");

        await openInstalled(window, "Plug-ins");
        const offers = window.getByRole("region", { name: "On your servers", exact: true });

        await expect(offers.getByRole("listitem")).toHaveCount(1);
        await expect(offers.getByRole("listitem")).toContainText("npm:chef-jar");

        await captureThemes(window, desktop, "server-offer");

        expect(await loadedFrom()).toEqual(["here"]);

        const listed = await pantry.request({ type: "plugins" });
        const digest =
          listed.type === "plugins" ? listed.plugins.find(({ id }) => id === "jar")?.digest : null;

        expect(digest).toBeTruthy();
        expect(
          await window.evaluate(
            (url) => fetch(url).then((response) => response.status),
            `chef-plugin://jar/${digest}/app.js`,
          ),
        ).toBe(404);

        expect(
          await ask(window, pantryId, {
            type: "plugin-file",
            id: "jar",
            digest: digest!,
            path: "app.js",
          }),
        ).toContain("Chef never loads a plug-in's code from a server");

        await offers.getByRole("button", { name: "Install Jar on this computer" }).click();
        const consent = window.getByRole("alertdialog", { name: "Install Jar on this computer?" });

        await expect(consent).toContainText("Chef downloads it from npm:chef-jar, not from Pantry");
        await expect(consent).toHaveCSS("opacity", "1");

        await captureThemes(window, desktop, "server-offer-consent");
        await consent.getByRole("button", { name: "Install", exact: true }).click();

        await expect(window.getByRole("switch", { name: "Enable Jar", exact: true })).toBeChecked({
          timeout: 30_000,
        });

        await expect(offers).toHaveCount(0);
        await expect.poll(loadedFrom).toEqual(["here", "npm"]);
      };

      await use().finally(() => Promise.all([kitchen.stop(), pantry.stop()]));
    });
  });
});
