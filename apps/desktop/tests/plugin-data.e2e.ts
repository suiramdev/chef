import path from "node:path";

import type { Command } from "@chef/protocol";
import { expect, type Page, test } from "@playwright/test";

import { openInstalled } from "./desktop-fixture";
import { missionSidebar, openMissionTool } from "./mission-sidebar";
import { fixtureGenerations, withModelDesktop } from "./model-fixture";
import { install, writePlugin } from "./plugin-fixture";
import {
  createRepository,
  remoteProject,
  type Server,
  standaloneServer,
  startRemoteMission,
} from "./server-fixture";

const board = `
import { definePlugin } from "@usechef/plugin-sdk/app";
import { Button } from "@usechef/ui/components/button";
import { createElement as h, useState } from "react";

export default definePlugin((chef) => {
  chef.styles(\`
    .board { display: grid; gap: 16px; align-content: start; padding: 24px; }
    .board h1 { font-size: 20px; font-weight: 600; }
    .board h2 { color: var(--muted-foreground); }
    .board ul { display: grid; gap: 8px; }
    .board li { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border: 1px solid var(--border); border-radius: 12px; }
    .board li span { flex: 1; }
  \`);

  function Board() {
    const missions = chef.useMissions();
    const projects = chef.useProjects();
    const agents = chef.useAgents();
    const servers = chef.useServers().map((server) => server.id === "local" ? { ...server, name: "This computer" } : server);
    const [said, setSaid] = useState("");
    const act = (work) => () => work().then((result) => setSaid(result ?? "Done"), (cause) => setSaid(cause.message));
    const row = (mission) => {
      const project = projects.find(({ id }) => id === mission.projectId)?.name ?? "no project";
      const state = mission.archived ? "archived" : mission.status;

      return h("li", { key: mission.id },
        h("span", null, mission.name + " · " + project + " · " + state),
        h(Button, { variant: "outline", size: "sm", onClick: () => chef.open({ type: "mission", missionId: mission.id }) }, "Open"),
        h(Button, { variant: "outline", size: "sm", onClick: act(() => chef.sendMessage(mission.id, "Season it")) }, "Send"),
        h(Button, { variant: "outline", size: "sm", onClick: act(() => mission.archived ? chef.unarchiveMission(mission.id) : chef.archiveMission(mission.id)) }, mission.archived ? "Unarchive" : "Archive"));
    };

    return h("div", { className: "board" },
      h("h1", null, "Mission board"),
      h("p", { role: "note" }, said),
      servers.map((server) => h("section", { key: server.id, "aria-label": server.name },
        h("h2", null, server.name + " · " + (server.connected ? "connected" : "disconnected") + " · " + agents.filter(({ serverId }) => serverId === server.id).length + " agents"),
        h(Button, { size: "sm", onClick: act(async () => "Started on " + ((await chef.startMission({ prompt: "Cook the rice", serverId: server.id, projectId: projects.find(({ serverId }) => serverId === server.id)?.id })).serverId === server.id ? server.name : "another server")) }, "Start"),
        h("ul", null, missions.filter(({ serverId }) => serverId === server.id).map(row)))));
  }

  chef.page({ id: "board", title: "Board", sidebar: true, component: Board });
});
`;

const rules = `
import { definePlugin } from "@usechef/plugin-sdk/daemon";

export default definePlugin((chef) => {
  chef.operation("mission.archive", async (next, input) => {
    const mission = (await chef.missions()).find(({ id }) => id === input.missionId);
    if (mission.name === "Kitchen soup") throw new Error("The soup isn't served yet");
    await next(input);
  });
});
`;

const runs = `
import { definePlugin } from "@usechef/plugin-sdk/app";
import { Button } from "@usechef/ui/components/button";
import { createElement as h, useState } from "react";

const stateOf = ({ status, preparing, lastRun, archived }) =>
  [status, preparing && "preparing", lastRun ? lastRun.result : String(lastRun), archived && "archived"].filter(Boolean).join(" · ");

export default definePlugin((chef) => {
  chef.styles(\`
    .runs { display: grid; gap: 16px; align-content: start; padding: 24px; }
    .runs h1 { font-size: 20px; font-weight: 600; }
    .runs li { display: flex; gap: 12px; padding: 12px; border: 1px solid var(--border); border-radius: 12px; }
    .runs li span { flex: 1; }
  \`);

  function Runs() {
    const missions = chef.useMissions();
    const [project] = chef.useProjects().filter(({ serverId }) => serverId === "local");
    const [heard, setHeard] = useState("");

    return h("div", { className: "runs" },
      h("h1", null, "Runs"),
      h(Button, { onClick: () => chef.startMission({ prompt: "Cook the rice", projectId: project.id }) }, "Start"),
      h(Button, { variant: "outline", onClick: () => chef.call("runs").then(setHeard) }, "Ask the daemon"),
      h("p", { role: "note" }, heard),
      h("ul", null, missions.map((mission) => h("li", { key: mission.id, "aria-label": mission.serverId === "local" ? "Here" : "There" },
        h("span", null, mission.name), h("output", null, stateOf(mission)),
        h(Button, { variant: "outline", size: "sm", onClick: () => chef.open({ type: "mission", missionId: mission.id }) }, "Open")))));
  }

  chef.page({ id: "runs", title: "Runs", sidebar: true, component: Runs });
  chef.missionTab({ id: "runs", title: "Runs", component: ({ mission }) => h("p", { className: "run-tab" }, stateOf(mission)) });
});
`;

const heardRuns = `
import { definePlugin } from "@usechef/plugin-sdk/daemon";

export default definePlugin((chef) => {
  chef.method("runs", async () =>
    (await chef.missions()).map(({ status, preparing, lastRun }) => [status, preparing, lastRun?.result, Date.parse(lastRun?.endedAt) <= Date.now()].join(" ")).join(", "));
});
`;

const showPage = (window: Page, id: string) =>
  window.evaluate((name) => {
    location.hash = `/plugins/${name}/${name}`;
  }, id);

const showBoard = (window: Page) => showPage(window, "board");

async function pair(window: Page, server: Server, name: string): Promise<void> {
  const pairing = await server.pair();

  await window.evaluate((input) => globalThis.window.chef.addServer(input), {
    address: pairing.url,
    code: pairing.code,
    name,
  });
}

test("a plug-in lists missions of every server live, and starts, opens, messages and archives them where they live", async () => {
  test.setTimeout(240_000);
  await withModelDesktop(async (desktop, fixture) => {
    const directory = path.join(desktop.directory, "kitchen");
    const kitchen = await standaloneServer(directory, fixture.server);

    const use = async () => {
      await kitchen.start();
      const project = await remoteProject(kitchen, directory, "Menu");
      const soup = await startRemoteMission(kitchen, "Kitchen soup", "Make a soup.", project);

      await startRemoteMission(kitchen, "Kitchen stew", "Make a stew.");
      await kitchen.request({
        type: "install-plugin-package",
        source: await writePlugin(directory, { id: "rules", name: "House rules", daemon: rules }),
      });

      const { window } = await fixture.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });
      await desktop.resize(1440, 900);
      await openInstalled(window, "Plug-ins");
      await install(
        window,
        await writePlugin(desktop.directory, { id: "board", name: "Board", app: board }),
        "Board",
      );

      await showBoard(window);
      const page = window.locator(".board");
      const said = page.getByRole("note");
      const here = page.getByRole("region").first();
      const there = page.getByRole("region", { name: "Kitchen", exact: true });

      await expect(here).toContainText("connected");
      await expect(there).toHaveCount(0);

      await pair(window, kitchen, "Kitchen");

      await expect(there).toContainText("Kitchen · connected");

      const soupRow = there.getByRole("listitem").filter({ hasText: "Kitchen soup" });
      const stewRow = there.getByRole("listitem").filter({ hasText: "Kitchen stew" });

      await expect(soupRow).toContainText("Kitchen soup · Menu · idle");
      await expect(stewRow).toContainText("Kitchen stew · no project · idle");
      await expect(here.getByRole("listitem")).toHaveCount(0);

      await here.getByRole("button", { name: "Start", exact: true }).click();

      await expect(here.getByRole("listitem")).toHaveCount(1);
      await expect(here.getByRole("listitem")).toContainText("· no project · idle");
      await expect(there.getByRole("listitem")).toHaveCount(2);

      await there.getByRole("button", { name: "Start", exact: true }).click();

      await expect(said).toHaveText("Started on Kitchen");
      await expect(there.getByRole("listitem")).toHaveCount(3);

      await stewRow.getByRole("button", { name: "Archive", exact: true }).click();

      await expect(stewRow).toContainText("archived");

      await soupRow.getByRole("button", { name: "Archive", exact: true }).click();

      await expect(said).toContainText("House rules stopped this: The soup isn't served yet");
      await expect(soupRow).toContainText("idle");

      for (const colorScheme of ["light", "dark"] as const) {
        await window.emulateMedia({ reducedMotion: "reduce", colorScheme });
        await desktop.screenshot(test.info().outputPath(`board-${colorScheme}.png`));
      }

      await stewRow.getByRole("button", { name: "Unarchive", exact: true }).click();

      await expect(stewRow).toContainText("idle");

      await soupRow.getByRole("button", { name: "Send", exact: true }).click();

      await expect(said).toHaveText("Done");

      await soupRow.getByRole("button", { name: "Open", exact: true }).click();

      await expect(window).toHaveURL(new RegExp(`#/missions/.+~${soup}$`));
      await expect(
        window.getByRole("log", { name: "Messages", exact: true }).getByText("Season it"),
      ).toBeVisible();

      await kitchen.stop();
      await showBoard(window);

      await expect(there).toContainText("Kitchen · disconnected");
    };

    await use().finally(() => kitchen.stop());
  });
});

test("a plug-in sees a mission being prepared and how each run ends, live, on every server", async () => {
  test.setTimeout(240_000);
  await withModelDesktop(async (desktop, fixture) => {
    const directory = path.join(desktop.directory, "kitchen");
    const kitchen = await standaloneServer(directory, fixture.server);

    fixture.server.generate("title", (request) => {
      const title = fixtureGenerations.title(request);

      return { ...title, chunks: [{ hold: "title" }] };
    });

    fixture.server.script("Cook the rice", () => ({
      httpFailure: { status: 400, body: "The stove is off" },
    }));

    fixture.server.script("Light the stove", () => ({ chunks: [{ hold: "stove" }, "Lit."] }));
    fixture.server.script("Stir it", () => ({ chunks: [{ hold: "stir" }, "Stirred."] }));
    fixture.server.script("Simmer it", () => ({ chunks: [{ hold: "simmer" }, "Simmered."] }));

    const use = async () => {
      const { window } = await fixture.launch();
      const request = (command: Command) =>
        window.evaluate((value) => globalThis.window.chef.request(value), command);

      const message = (missionId: string, prompt: string): Command => ({
        type: "send-message",
        missionId,
        prompt,
        model: fixture.model,
        effort: null,
        approvalMode: "auto",
        context: { mentions: [], attachmentIds: [] },
      });

      await window.emulateMedia({ reducedMotion: "reduce" });
      await desktop.resize(1440, 900);
      await request({
        type: "create-project",
        name: "Menu",
        sources: [{ type: "local", path: await createRepository(desktop.directory, "Menu") }],
      });

      await openInstalled(window, "Plug-ins");
      await install(
        window,
        await writePlugin(desktop.directory, {
          id: "runs",
          name: "Runs",
          app: runs,
          daemon: heardRuns,
        }),
        "Runs",
      );

      await showPage(window, "runs");
      const page = window.locator(".runs");
      const here = page.getByRole("listitem", { name: "Here", exact: true });
      const there = page.getByRole("listitem", { name: "There", exact: true });
      const state = here.getByRole("status");

      await page.getByRole("button", { name: "Start", exact: true }).click();

      await expect(state).toHaveText("working · preparing · null");

      await desktop.screenshot(test.info().outputPath("preparing.png"));
      fixture.server.release("title");

      await expect(state).toHaveText("idle · failed");

      const snapshot = await request({ type: "snapshot" });
      const mission = snapshot.type === "snapshot" ? (snapshot.snapshot.missions[0]?.id ?? "") : "";

      await request(message(mission, "Light the stove"));
      await fixture.server.waiting("stove");

      await expect(state).toHaveText("working · failed");

      fixture.server.release("stove");

      await expect(state).toHaveText("idle · completed");

      await request(message(mission, "Stir it"));
      await fixture.server.waiting("stir");

      await expect(state).toHaveText("working · completed");

      await request({ type: "cancel-run", missionId: mission });

      await expect(state).toHaveText("idle · stopped");

      await page.getByRole("button", { name: "Ask the daemon", exact: true }).click();

      await expect(page.getByRole("note")).toHaveText("idle false stopped true");

      await kitchen.start();
      const soup = await startRemoteMission(kitchen, "Kitchen soup", "Make a soup.");

      await pair(window, kitchen, "Kitchen");

      await expect(there).toContainText("idle · completed");

      await kitchen.request(message(soup, "Simmer it"));
      await fixture.server.waiting("simmer");

      await expect(there).toContainText("working · completed");

      await kitchen.stop();
      await kitchen.start();

      await expect(there).toContainText("idle · interrupted", { timeout: 60_000 });

      await desktop.screenshot(test.info().outputPath("ended.png"));
      await there.getByRole("button", { name: "Open", exact: true }).click();

      await openMissionTool(window, "Activity");
      await missionSidebar(window).getByRole("tab", { name: "Runs", exact: true }).click();

      await expect(missionSidebar(window).locator(".run-tab")).toHaveText("idle · interrupted");

      await request({ type: "set-mission-archived", missionId: mission, archived: true });
      await showPage(window, "runs");

      await expect(state).toHaveText("idle · stopped · archived");
    };

    await use().finally(() => kitchen.stop());
  });
});
