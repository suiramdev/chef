import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Snapshot } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "playwright";

import { openMoreLink } from "./desktop-fixture";
import { openMissionTool } from "./mission-sidebar";
import { piFixtureModelId, withPiDesktop } from "./pi-fixture";
import { remoteProject, type Server, standaloneServer } from "./server-fixture";

const screenshots = process.env.CHEF_E2E_SCREENSHOT_DIR;

async function startRemoteMission(
  server: Server,
  name: string,
  prompt: string,
  projectId: string | null = null,
) {
  const snapshot = await server.request({ type: "snapshot" });

  if (snapshot.type !== "snapshot") throw new Error(`Expected a snapshot: ${snapshot.type}`);
  const account = snapshot.snapshot.agentAccounts.find((item) => item.harnessId === "pi");

  if (!account) throw new Error("Expected the server's Pi account");

  const started = await server.request({
    type: "start-mission",
    projectId,
    agentAccountId: account.id,
    mode: "worktree",
    prompt,
    context: { mentions: [], attachmentIds: [] },
    model: piFixtureModelId,
    effort: null,
    approvalMode: "auto",
  });

  if (started.type !== "mission-started")
    throw new Error(`Expected a mission: ${JSON.stringify(started)}`);

  await expect
    .poll(async () => {
      const reply = await server.request({ type: "snapshot" });

      return reply.type === "snapshot"
        ? reply.snapshot.activity.some((entry) => entry.missionId === started.missionId)
        : true;
    })
    .toBe(false);

  await expect
    .poll(async () => {
      const reply = await server.request({ type: "snapshot" });

      return reply.type === "snapshot"
        ? reply.snapshot.missions.find((mission) => mission.id === started.missionId)?.name
        : undefined;
    })
    .toBe("Fixture conversation");

  const renamed = await server.request({
    type: "rename-mission",
    missionId: started.missionId,
    name,
  });

  expect(renamed.type).toBe("snapshot");

  return started.missionId;
}

async function localSnapshot(window: Page): Promise<Snapshot> {
  const reply = await window.evaluate(() => globalThis.window.chef.request({ type: "snapshot" }));

  if (reply.type !== "snapshot") throw new Error(`Expected a snapshot: ${reply.type}`);

  return reply.snapshot;
}

async function startLocalMission(window: Page, name: string) {
  const before = new Set((await localSnapshot(window)).missions.map((mission) => mission.id));

  await window.getByLabel("Prompt", { exact: true }).fill("Plan a picnic.");
  await window.getByRole("button", { name: "Start mission", exact: true }).click();

  await expect(window.getByRole("status").filter({ hasText: /^Response complete$/ })).toBeVisible();

  const started = (await localSnapshot(window)).missions.find((mission) => !before.has(mission.id));

  if (!started) throw new Error("Expected a new local Mission");

  await expect
    .poll(
      async () =>
        (await localSnapshot(window)).missions.find((mission) => mission.id === started.id)?.name,
    )
    .toBe("Fixture conversation");

  await window.evaluate(
    ({ missionId, name }) =>
      globalThis.window.chef.request({ type: "rename-mission", missionId, name }),
    { missionId: started.id, name },
  );

  return started.id;
}

function sidebar(window: Page) {
  const navigation = window.getByRole("navigation", { name: "Main", exact: true });

  return {
    navigation,
    mission: (name: string) => navigation.getByRole("link", { name, exact: true }),
  };
}

async function openServers(window: Page) {
  await openMoreLink(window, "Settings");
  await window.getByRole("link", { name: "Connections", exact: true }).click();

  await expect(window.getByRole("heading", { name: "Connections", level: 1 })).toBeVisible();

  return window.getByRole("list", { name: "Servers", exact: true });
}

async function exitSettings(window: Page) {
  await window.getByRole("link", { name: "Exit settings", exact: true }).click();
}

function row(list: Locator, name: string) {
  return list.getByRole("listitem", { name, exact: true });
}

async function capture(desktop: { screenshot(destination: string): Promise<void> }, name: string) {
  if (screenshots) await desktop.screenshot(path.join(screenshots, `${name}.png`));
}

test("the desktop app uses a second server over TCP next to This computer: add, use, offline, off, rename and remove", async () => {
  test.setTimeout(240_000);

  await withPiDesktop(async (desktop, pi) => {
    const server = await standaloneServer(path.join(desktop.directory, "server"), pi.server);

    const use = async () => {
      await server.start();
      const remoteMission = await startRemoteMission(server, "Remote soup", "Make a soup.");
      const larder = await remoteProject(server, path.join(desktop.directory, "server"), "Larder");
      const larderMission = await startRemoteMission(
        server,
        "Remote larder",
        "Stock the larder.",
        larder,
      );

      const { window } = await pi.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });
      await desktop.resize(1280, 800);

      const localMission = await startLocalMission(window, "Local picnic");
      let servers = await openServers(window);

      await expect(servers.getByRole("listitem")).toHaveCount(1);

      const local = servers.getByRole("listitem").filter({ hasText: "This computer" });

      await expect(local).toContainText("Connected");
      await expect(local).toContainText("1 mission");
      await expect(local.getByRole("button")).toHaveCount(0);

      const pairing = await server.pair();

      expect(pairing.url).toBe(`http://127.0.0.1:${server.port}`);

      await window.getByRole("button", { name: "Add server", exact: true }).click();
      const dialog = window.getByRole("dialog", { name: "Add a server", exact: true });
      const code = dialog.getByLabel("Link or code", { exact: true });
      const address = dialog.getByLabel("Address", { exact: true });
      const next = dialog.getByRole("button", { name: /^(Continue|Try again)$/ });
      const netbird = dialog.getByRole("checkbox", { name: /NetBird address/ });

      await expect(address).toHaveCount(0);

      await capture(desktop, "servers-add");
      await dialog.getByRole("button", { name: "Set up a new server", exact: true }).click();
      const setup = window.getByRole("dialog", { name: "Set up a new server", exact: true });

      await expect(setup).toContainText("tailscale serve --bg 7420");

      await capture(desktop, "servers-setup");
      await setup.getByRole("tab", { name: "Your own domain", exact: true }).click();

      await expect(setup).toContainText("chef-daemon pair --url https://chef.example.com");

      await setup.getByRole("button", { name: "I have the link", exact: true }).click();
      await code.fill("ZZZZ-ZZZZ");
      await address.fill("http://10.99.1.20:8787");

      await expect(netbird).not.toBeChecked();

      await next.click();

      await expect(dialog.getByRole("alert")).toContainText("Confirm that 10.99.1.20");

      await netbird.click();

      await expect(netbird).toBeChecked();
      await expect(dialog.getByRole("alert")).toHaveCount(0);

      await capture(desktop, "servers-netbird");
      await address.fill("http://10.99.1.21:8787");

      await expect(netbird).not.toBeChecked();

      await address.fill("http://127.0.0.1:9");

      await expect(netbird).toHaveCount(0);

      await next.click();

      await expect(dialog.getByRole("alert")).toContainText("can't reach this address");
      await expect(address).toHaveAttribute("aria-invalid", "true");

      await address.fill(pairing.url);
      await next.click();

      await expect(dialog.getByRole("alert")).toContainText("doesn't know this code");
      await expect(code).toHaveAttribute("aria-invalid", "true");

      await code.fill(pairing.link);

      await expect(address).toHaveCount(0);

      await next.click();
      const check = window.getByRole("dialog", { name: /^Add .+\?$/ });

      await expect(check).toContainText(pairing.url);
      await expect(check).toContainText("On this computer");
      await expect(window.getByTestId("server-row")).toHaveCount(1);

      await capture(desktop, "servers-check");
      await check.getByLabel("Name", { exact: true }).fill("Kitchen");
      await check.getByRole("button", { name: "Add server", exact: true }).click();

      await expect(check).toBeHidden();

      const kitchen = row(servers, "Kitchen");

      await expect(servers.getByRole("listitem").first()).toContainText("This computer");
      await expect(kitchen).toContainText("Connected");
      await expect(kitchen).toContainText(`127.0.0.1:${server.port}`);
      await expect(kitchen).toContainText("2 missions");

      await capture(desktop, "servers-settings");

      const stored = await readFile(
        path.join(desktop.dataDirectory, "profile", "servers.json"),
        "utf8",
      );

      expect(stored).toContain('"name": "Kitchen"');
      expect(stored).not.toContain("cdt_");
      expect(
        await window.evaluate(async () => JSON.stringify(await globalThis.window.chef.servers())),
      ).not.toContain("cdt_");

      await exitSettings(window);
      let side = sidebar(window);
      const remoteRow = side.mission("Remote soup");

      await expect(remoteRow).toBeVisible();
      await expect(remoteRow).toHaveAccessibleDescription(/On Kitchen/);
      await expect(side.mission("Local picnic")).toBeVisible();
      await expect(side.mission("Local picnic")).not.toHaveAccessibleDescription(/Kitchen/);

      await remoteRow.click();

      await expect(window.getByRole("heading", { name: "Remote soup", exact: true })).toBeVisible();
      await expect(window).toHaveURL(new RegExp(`~${remoteMission}$`));
      await expect(
        window.getByText("Fixture streamed reply.").filter({ visible: true }).first(),
      ).toBeVisible();

      const chat = window.getByRole("form", { name: "Send message", exact: true });

      await chat.getByLabel("Message", { exact: true }).fill("Season it with thyme.");
      await chat.getByRole("button", { name: "Send message", exact: true }).click();

      await expect(
        window.getByText("Season it with thyme.").filter({ visible: true }).first(),
      ).toBeVisible();

      await expect(
        window.getByRole("status").filter({ hasText: /^Response complete$/ }),
      ).toBeVisible();

      await expect
        .poll(async () => {
          const thread = await server.request({
            type: "thread",
            missionId: remoteMission,
            after: 0,
          });

          return thread.type === "thread-state" ? JSON.stringify(thread.events) : "";
        })
        .toContain("Season it with thyme.");

      expect(
        (await localSnapshot(window)).missions.some((mission) => mission.id === remoteMission),
      ).toBe(false);

      await side.navigation.getByRole("button", { name: "Larder on Kitchen", exact: true }).click();
      await side.mission("Remote larder").click();

      await expect(
        window.getByRole("heading", { name: "Remote larder", exact: true }),
      ).toBeVisible();

      await openMissionTool(window, "Terminal");
      const terminal = window.getByRole("textbox", { name: "Terminal input", exact: true });

      await expect(terminal).toBeEnabled({ timeout: 20_000 });

      await terminal.focus();
      await terminal.pressSequentially("printf 'jam\\n' > shelf.txt; printf 'from-%s\\n' kitchen");
      await window.keyboard.press("Enter");

      await expect(window.locator(".xterm-accessibility-tree")).toContainText("from-kitchen");

      await expect
        .poll(async () => {
          const reply = await server.request({ type: "snapshot" });

          return reply.type === "snapshot"
            ? reply.snapshot.sessions.some(
                (session) => session.kind === "terminal" && session.missionId === larderMission,
              )
            : false;
        })
        .toBe(true);

      await openMissionTool(window, "Changes");

      await expect(
        window.getByText("shelf.txt", { exact: true }).filter({ visible: true }).first(),
      ).toBeVisible({ timeout: 20_000 });

      await capture(desktop, "remote-terminal-changes");
      await remoteRow.click();

      await expect(window.getByRole("heading", { name: "Remote soup", exact: true })).toBeVisible();

      await capture(desktop, "remote-mission");

      await server.stop();

      await expect(
        window.getByText("Kitchen is offline", { exact: true }).filter({ visible: true }),
      ).toBeVisible({
        timeout: 20_000,
      });

      await expect(window.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
      await expect(remoteRow).toHaveAccessibleDescription(/Kitchen is offline/);

      await capture(desktop, "server-offline");

      await side.mission("Local picnic").click();

      await expect(
        window.getByRole("heading", { name: "Local picnic", exact: true }),
      ).toBeVisible();

      await expect(
        window.getByText("Kitchen is offline", { exact: true }).filter({ visible: true }),
      ).toHaveCount(0);

      await chat.getByLabel("Message", { exact: true }).fill("Bring lemonade.");
      await chat.getByRole("button", { name: "Send message", exact: true }).click();

      await expect(
        window.getByText("Bring lemonade.").filter({ visible: true }).first(),
      ).toBeVisible();

      await expect(
        window.getByRole("status").filter({ hasText: /^Response complete$/ }),
      ).toBeVisible();

      await server.start();
      await remoteRow.click();
      const offline = window
        .getByText("Kitchen is offline", { exact: true })
        .filter({ visible: true });

      const retry = window.getByRole("button", { name: "Try again", exact: true });

      await expect(async () => {
        if (
          (await retry.count()) > 0 &&
          (await retry.isEnabled({ timeout: 500 }).catch(() => false))
        )
          await retry.click({ timeout: 1_000 }).catch(() => undefined);

        await expect(offline).toHaveCount(0, { timeout: 1_000 });
      }).toPass({ timeout: 30_000 });

      await expect(remoteRow).toHaveAccessibleDescription(/On Kitchen/);
      await expect(
        window.getByText("Season it with thyme.").filter({ visible: true }).first(),
      ).toBeVisible();

      servers = await openServers(window);
      const kitchenRow = row(servers, "Kitchen");

      await kitchenRow.getByRole("button", { name: "Actions for Kitchen", exact: true }).click();
      await window.getByRole("menuitem", { name: "Rename", exact: true }).click();
      await kitchenRow.getByLabel("Name for Kitchen", { exact: true }).fill("Pantry");
      await window.keyboard.press("Enter");

      const pantry = row(servers, "Pantry");

      await expect(pantry).toContainText("Connected");

      await pantry.getByRole("button", { name: "Actions for Pantry" }).click();
      await window.getByRole("menuitem", { name: "Turn off", exact: true }).click();

      await expect(pantry).toContainText("Turned off");

      await exitSettings(window);
      side = sidebar(window);

      await expect(side.mission("Remote soup")).toHaveCount(0);
      await expect(side.mission("Local picnic")).toBeVisible();

      servers = await openServers(window);
      await row(servers, "Pantry").getByRole("button", { name: "Turn on Pantry" }).click();

      await expect(row(servers, "Pantry")).toContainText("Connected");

      await exitSettings(window);

      await expect(side.mission("Remote soup")).toHaveAccessibleDescription(/On Pantry/);

      const listed = await server.request({ type: "list-devices" });

      if (listed.type !== "devices") throw new Error(`Expected devices: ${listed.type}`);

      for (const device of listed.devices)
        await server.request({ type: "revoke-device", deviceId: device.id });

      servers = await openServers(window);

      await expect(row(servers, "Pantry")).toContainText("No access");

      await capture(desktop, "servers-no-access");
      await row(servers, "Pantry").getByRole("button", { name: "Pair Pantry again" }).click();
      const again = window.getByRole("dialog", { name: /^Pair Pantry again/ });

      await again.getByLabel("Link or code", { exact: true }).fill((await server.pair()).code);

      await expect(again.getByLabel("Address", { exact: true })).toHaveValue(pairing.url);

      await again.getByRole("button", { name: "Continue", exact: true }).click();
      await again.getByRole("button", { name: "Pair again", exact: true }).click();

      await expect(again).toBeHidden();
      await expect(servers.getByRole("listitem")).toHaveCount(2);
      await expect(row(servers, "Pantry")).toContainText("Connected");

      await row(servers, "Pantry").getByRole("button", { name: "Actions for Pantry" }).click();
      await window.getByRole("menuitem", { name: "Remove server…", exact: true }).click();
      const confirm = window.getByRole("alertdialog", { name: "Remove Pantry?", exact: true });

      await expect(confirm).toContainText("keep running there");

      await confirm.getByRole("button", { name: "Remove server", exact: true }).click();

      await expect(servers.getByRole("listitem")).toHaveCount(1);

      await exitSettings(window);

      await expect(side.mission("Remote soup")).toHaveCount(0);
      await expect(side.mission("Local picnic")).toBeVisible();

      expect(server.running()).toBe(true);

      const after = await server.request({ type: "snapshot" });

      expect(
        after.type === "snapshot" &&
          after.snapshot.missions.some((item) => item.id === remoteMission),
      ).toBe(true);

      expect(
        JSON.parse(
          await readFile(path.join(desktop.dataDirectory, "profile", "servers.json"), "utf8"),
        ).servers,
      ).toEqual([]);

      expect(localMission).not.toBe(remoteMission);

      await desktop.close();
    };

    await use().finally(() => server.stop());
  });
});
