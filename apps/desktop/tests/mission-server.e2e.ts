import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

import { protocolVersion, type Snapshot } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";
import { WebSocketServer } from "ws";

import { fixtureModel, withModelDesktop } from "./model-fixture";
import {
  createRepository,
  freePort,
  remoteProject,
  type Server,
  standaloneServer,
} from "./server-fixture";

const screenshots = process.env.CHEF_E2E_SCREENSHOT_DIR;

async function localSnapshot(window: Page): Promise<Snapshot> {
  const reply = await window.evaluate(() => globalThis.window.chef.request({ type: "snapshot" }));

  if (reply.type !== "snapshot") throw new Error(`Expected a snapshot: ${reply.type}`);

  return reply.snapshot;
}

async function serverSnapshot(server: Server): Promise<Snapshot> {
  const reply = await server.request({ type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error(`Expected a snapshot: ${reply.type}`);

  return reply.snapshot;
}

async function addServer(window: Page, server: Server, name: string): Promise<string> {
  const { code, url } = await server.pair();
  const added = await window.evaluate((input) => globalThis.window.chef.addServer(input), {
    address: url,
    code,
    name,
  });

  return added.id;
}

function composer(window: Page) {
  const region = window.getByRole("region", { name: "New mission", exact: true });
  const picker = (name: "Server" | "Project") =>
    region.getByRole("combobox", { name, exact: true });

  const options = async (name: "Server" | "Project") => {
    const listbox = window.getByRole("listbox");

    await expect(listbox).toHaveCount(0);

    await picker(name).click();

    await expect(listbox).toBeVisible();

    const labels = await listbox.getByRole("option").allInnerTexts();

    await window.keyboard.press("Escape");

    await expect(listbox).toHaveCount(0);

    return labels.map((label) => label.replace(/\s+/g, " ").trim());
  };

  return {
    region,
    server: picker("Server"),
    project: picker("Project"),
    model: region.getByRole("button", { name: /^Model: / }),
    prompt: region.getByLabel("Prompt", { exact: true }),
    start: region.getByRole("button", { name: "Start mission", exact: true }),
    options,
    pick: async (name: "Server" | "Project", option: RegExp | string) => {
      await picker(name).click();
      await window.getByRole("option", { name: option }).click();

      await expect(window.getByRole("listbox")).toHaveCount(0);
    },
    open: async () => {
      await window.getByRole("link", { name: "New mission", exact: true }).click();

      await expect(region).toBeVisible();
    },
  };
}

async function startMission(window: Page, prompt: string) {
  const { prompt: input, start } = composer(window);

  await input.fill(prompt);
  await start.click();

  await expect(
    window.getByRole("form", { name: "Send message", exact: true }).filter({ visible: true }),
  ).toBeVisible();

  await expect(
    window.getByRole("status").filter({ hasText: /^Response complete$/, visible: true }),
  ).toBeVisible();
}

function missionsWith(snapshot: Snapshot, projectId: string) {
  return snapshot.missions.filter((mission) => mission.projectId === projectId);
}

async function gitHost(directory: string) {
  const repository = await createRepository(directory, "Cellar");

  execFileSync("git", ["update-server-info"], { cwd: repository });
  const host = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://127.0.0.1");
    const file = path.join(repository, ".git", path.normalize(pathname).replace("/cellar.git", ""));

    readFile(file).then(
      (content) => response.end(content),
      () => response.writeHead(404).end(),
    );
  });

  const port = await freePort();

  host.listen(port, "127.0.0.1");
  await once(host, "listening");

  return {
    url: `http://127.0.0.1:${port}/cellar.git`,
    close: () => host.close(),
  };
}

async function incompatibleServer(port: number) {
  const host = createServer((_request, response) =>
    response
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ ticket: "e2e" })),
  );

  const sockets = new WebSocketServer({ server: host });

  sockets.on("connection", (socket) =>
    socket.on("message", (data) => {
      const { id } = JSON.parse(String(data));

      socket.send(
        JSON.stringify({
          id,
          type: "hello",
          protocolVersion: protocolVersion + 1,
          daemonVersion: "99.0.0",
          environmentId: "attic",
          machine: { id: "attic", name: "attic", platform: "linux" },
          capabilities: {},
          managed: false,
          scopes: [],
        }),
      );
    }),
  );

  host.listen(port, "127.0.0.1");
  await once(host, "listening");

  return () => {
    for (const socket of sockets.clients) socket.terminate();
    host.close();
  };
}

test("a mission starts on the server picked in the composer, in one of that server's projects", async () => {
  test.setTimeout(300_000);

  await withModelDesktop(async (desktop, fixture) => {
    const kitchenDirectory = path.join(desktop.directory, "kitchen");
    const atticDirectory = path.join(desktop.directory, "attic");
    const kitchen = await standaloneServer(kitchenDirectory, fixture.server);
    const attic = await standaloneServer(atticDirectory, fixture.server);
    const host = await gitHost(path.join(desktop.directory, "host"));
    const capture = async (name: string) => {
      if (screenshots) await desktop.screenshot(path.join(screenshots, `${name}.png`));
    };

    let stopIncompatible = () => {};

    const use = async () => {
      await kitchen.start();
      await attic.start();
      const larder = await remoteProject(kitchen, kitchenDirectory, "Larder");
      const { window } = await fixture.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });
      await desktop.resize(1280, 800);

      const workshopPath = await createRepository(desktop.directory, "Workshop");
      const created = await window.evaluate(
        (source) =>
          globalThis.window.chef.request({
            type: "create-project",
            name: "Workshop",
            sources: [{ type: "local", path: source }],
          }),
        workshopPath,
      );

      if (created.type !== "project-created") throw new Error("Expected a local project");
      const workshop = created.projectId;
      const home = composer(window);

      await home.open();

      await expect(home.server).toHaveCount(0);
      await expect(home.project).toHaveText("Workshop");
      expect(await home.options("Project")).toEqual(["No project", "Workshop"]);

      await capture("composer-this-computer");

      const kitchenId = await addServer(window, kitchen, "Kitchen");

      const atticId = await addServer(window, attic, "Attic");

      await expect(home.server).toHaveText("this computer");
      await expect(home.project).toHaveText("Workshop");
      await expect
        .poll(() => home.options("Server"))
        .toEqual(["This computer Connected", "Kitchen Connected", "Attic Connected"]);

      expect(await home.options("Project")).toEqual(["No project", "Workshop", "Add a project"]);

      await startMission(window, "Sharpen the chisels.");

      const localMissions = missionsWith(await localSnapshot(window), workshop);

      expect(localMissions).toHaveLength(1);
      expect((await serverSnapshot(kitchen)).missions).toHaveLength(0);
      await expect(window.getByText("This mission runs on", { exact: false })).toHaveCount(0);

      await attic.stop();
      await home.open();

      await expect
        .poll(() => home.options("Server"), { timeout: 20_000 })
        .toEqual(["This computer Connected", "Kitchen Connected", "Attic Offline"]);

      await home.server.click();

      await expect(window.getByRole("option", { name: /^Attic/ })).toHaveAttribute(
        "aria-disabled",
        "true",
      );

      await capture("server-picker");
      await window.keyboard.press("Escape");

      stopIncompatible = await incompatibleServer(attic.port);
      await window.evaluate((id) => globalThis.window.chef.retryServer(id), atticId);

      await expect
        .poll(() => home.options("Server"), { timeout: 20_000 })
        .toEqual(["This computer Connected", "Kitchen Connected", "Attic Can't connect"]);

      await home.server.click();

      await expect(window.getByRole("option", { name: /^Attic/ })).toHaveAttribute(
        "aria-disabled",
        "true",
      );

      await window.keyboard.press("Escape");

      await home.prompt.fill("Stock the shelves.");
      await home.pick("Server", /^Kitchen/);

      await expect(home.server).toHaveText("Kitchen");
      await expect(home.project).toHaveText("Larder");
      await expect(home.prompt).toHaveText("Stock the shelves.");
      expect(await home.options("Project")).toEqual(["No project", "Larder", "Add a project"]);
      await expect(home.model).toBeEnabled();

      await home.model.click();
      const models = window.getByRole("dialog", { name: "Choose model", exact: true });

      await expect(
        models.getByRole("option", { name: new RegExp(`^${fixtureModel.name}`) }).first(),
      ).toBeVisible();

      await models
        .getByRole("option", { name: new RegExp(`^${fixtureModel.name}`) })
        .first()
        .click();

      await capture("composer-kitchen");
      await startMission(window, "Stock the shelves.");

      const [remoteMission, ...others] = missionsWith(await serverSnapshot(kitchen), larder);

      expect(others).toEqual([]);
      expect(remoteMission?.workspaces[0]?.workspacePath).toContain(kitchenDirectory);
      expect((await localSnapshot(window)).missions.map((mission) => mission.id)).toEqual(
        localMissions.map((mission) => mission.id),
      );

      await expect(window).toHaveURL(new RegExp(`${kitchenId}~${remoteMission?.id}$`));
      await expect(window.getByText("This mission runs on Kitchen", { exact: true })).toBeVisible();

      await capture("mission-on-kitchen");

      await home.open();

      await expect(home.server).toHaveText("Kitchen");
      await expect(home.project).toHaveText("Larder");

      await home.pick("Project", "Add a project");
      const drawer = window.getByRole("dialog", { name: "Add project on Kitchen", exact: true });

      await expect(drawer.getByRole("button", { name: "URL", exact: true })).toBeVisible();
      await expect(drawer.getByRole("button", { name: "Local", exact: true })).toHaveCount(0);

      await drawer.getByRole("button", { name: "URL", exact: true }).click();
      await drawer.getByLabel("Git URL", { exact: true }).fill(workshopPath);
      await drawer.getByRole("button", { name: "Add", exact: true }).click();

      await expect(drawer.getByRole("alert")).toContainText("not a folder");

      await drawer.getByLabel("Git URL", { exact: true }).fill(host.url);
      await drawer.getByRole("button", { name: "Add", exact: true }).click();

      await expect(drawer.getByLabel("Project name", { exact: true })).toHaveValue("cellar");

      await capture("add-project-on-kitchen");
      await drawer.getByRole("button", { name: "Create project", exact: true }).click();

      await expect(drawer).toHaveCount(0, { timeout: 30_000 });
      await expect(home.project).toHaveText("cellar");
      expect(await home.options("Project")).toEqual([
        "No project",
        "Larder",
        "cellar",
        "Add a project",
      ]);

      const cellar = (await serverSnapshot(kitchen)).projects.find(
        (project) => project.name === "cellar",
      );

      expect(cellar?.repositories[0]?.repositoryPath).toContain(
        path.join(kitchenDirectory, "projects"),
      );

      expect((await localSnapshot(window)).projects.map((project) => project.name)).toEqual([
        "Workshop",
      ]);

      await home.pick("Server", /^This computer/);

      await expect(home.project).toHaveText("Workshop");

      await home.pick("Server", /^Kitchen/);

      await expect(home.project).toHaveText("cellar");

      await desktop.close();
      const reopened = await desktop.launch();
      const again = composer(reopened);

      await again.open();

      await expect(again.server).toHaveText("Kitchen", { timeout: 20_000 });
      await expect(again.project).toHaveText("cellar");

      await again.prompt.fill("Count the bottles.");
      await kitchen.stop();

      await expect(reopened.getByText("Kitchen is offline", { exact: true })).toBeVisible({
        timeout: 20_000,
      });

      await expect(again.server).toHaveText("Kitchen");
      await expect(again.start).toBeDisabled();
      await expect(again.prompt).toHaveText("Count the bottles.");

      await reopened.evaluate((id) => globalThis.window.chef.removeServer(id), kitchenId);

      await expect(again.server).toHaveText("this computer");
      await expect(again.project).toHaveText("Workshop");
      await expect(again.start).toBeEnabled();

      await desktop.close();
    };

    await use().finally(async () => {
      host.close();
      stopIncompatible();
      await kitchen.stop();
      await attic.stop();
    });
  });
});
