import { once } from "node:events";
import { createServer, type Server } from "node:net";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { EnvironmentConnection, type TransportState } from "@chef/client-runtime/connection";
import { parsePairLink } from "@chef/client-runtime/links";
import { pairingTarget, pairWithSecret } from "@chef/client-runtime/pairing";
import type { DevicePlatform } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Schema } from "effect";
import type { ElectronApplication, Locator, Page } from "playwright";

import { withDesktop } from "./desktop-fixture";

async function freePort(): Promise<number> {
  const server = createServer();

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
    server.address(),
  );

  server.close();
  await once(server, "close");

  return port;
}

async function openDevices(window: Page) {
  await window.getByRole("link", { name: "Settings", exact: true }).click();
  await window.getByRole("link", { name: "Devices", exact: true }).click();

  await expect(window.getByRole("heading", { name: "Devices", level: 1 })).toBeVisible();
}

async function settle(window: Page) {
  await window.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => animation)),
    ),
  );
}

test("Settings > Devices shows the first-run state", async () => {
  await withDesktop(async (desktop) => {
    const window = await desktop.launch({ CHEF_DAEMON_LOOPBACK_ONLY: "1" });

    await openDevices(window);

    const machine = window.getByText(/Phones and computers that use Chef on/);

    await expect(machine).toBeVisible();
    await expect(
      window.getByText("No device yet. Turn on Listen on the network below", { exact: false }),
    ).toBeVisible();

    await expect(window.getByRole("button", { name: "Pair a device" })).toBeDisabled();
    await expect(window.getByRole("switch", { name: "Listen on the network" })).not.toBeChecked();
    await expect(window.getByTestId("listener-status")).toHaveText(
      "Off. When on, Chef listens on this computer for an https proxy:127.0.0.1:8787",
    );

    await expect(
      window.getByText("The phone needs the Chef app, and NetBird or Tailscale"),
    ).toBeVisible();

    await window.getByRole("link", { name: "Devices", exact: true }).focus();
    await window.keyboard.press("Enter");

    await expect(window).toHaveURL(/#\/settings\/devices$/);

    await desktop.close();
  });
});

test("CHEF_DAEMON_TCP listening opens the pair dialog with its access rules, all by keyboard", async () => {
  const port = await freePort();

  await withDesktop(async (desktop) => {
    const window = await desktop.launch({
      CHEF_DAEMON_TCP: `127.0.0.1:${port}`,
      CHEF_DAEMON_TOKEN: `e2e-${"t".repeat(32)}`,
    });

    await openDevices(window);

    const listen = window.getByRole("switch", { name: "Listen on the network" });

    await expect(listen).toBeChecked();
    await expect(listen).toBeDisabled();
    await expect(window.getByText("From CHEF_DAEMON_TCP")).toBeVisible();
    await expect(window.getByTestId("listener-status")).toHaveText(
      `Listening on 127.0.0.1:${port}`,
    );

    const pair = window.getByRole("button", { name: "Pair a device" });

    await expect(pair).toBeEnabled();

    await window.getByRole("link", { name: "Devices", exact: true }).focus();

    const focused = () => pair.evaluate((node) => node === document.activeElement);

    for (let step = 0; step < 40 && !(await focused()); step++) await window.keyboard.press("Tab");

    await expect(pair).toBeFocused();

    await window.keyboard.press("Enter");

    const dialog = window.getByRole("dialog", { name: "Pair a device" });

    await expect(dialog).toBeVisible();

    const read = dialog.getByRole("checkbox", { name: /^Read/ });
    const operate = dialog.getByRole("checkbox", { name: /^Operate/ });
    const terminal = dialog.getByRole("checkbox", { name: /^Terminal/ });

    await expect(read).toBeChecked();
    await expect(read).toBeDisabled();
    await expect(operate).toBeChecked();

    for (const name of ["Git", "Terminal", "Admin"])
      await expect(
        dialog.getByRole("checkbox", { name: new RegExp(`^${name}`) }),
      ).not.toBeChecked();

    await expect(dialog.getByText("Sensitive", { exact: true })).toHaveCount(3);

    await terminal.focus();
    await window.keyboard.press("Space");

    await expect(terminal).toBeChecked();

    await dialog.getByRole("button", { name: "Create code" }).click();

    const scan = window.getByRole("dialog", { name: "Scan with your phone" });

    await expect(scan).toBeVisible();
    await expect(scan.getByTestId("pairing-code")).toHaveText(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    await expect(scan).toContainText("Accessreadoperateterminal");
    await expect(scan.locator("code")).toHaveText(
      new RegExp(`^chef://pair\\?env=http%3A%2F%2F127\\.0\\.0\\.1%3A${port}#cps_`),
    );

    await window.keyboard.press("Escape");

    await expect(scan).toBeHidden();
    await expect(pair).toBeFocused();

    await desktop.close();
  });
});

async function holdPort(port: number): Promise<Server | null> {
  const server = createServer();
  const listening = once(server, "listening").then(() => server);
  const taken = once(server, "error").then(() => null);

  server.listen(port, "127.0.0.1");

  return Promise.race([listening, taken]);
}

type Phone = {
  readonly states: TransportState[];
  readonly connection: EnvironmentConnection;
};

async function pairPhone(
  window: Page,
  input: { secretOrCode: "code" | "secret"; deviceName: string; platform: DevicePlatform },
) {
  const dialog = window.getByRole("dialog");
  const link = parsePairLink((await dialog.locator("code").textContent()) ?? "");

  if (link?.kind !== "secret") throw new Error("Expected a one-time pairing link");
  const code = (await dialog.getByTestId("pairing-code").textContent()) ?? "";
  const target = pairingTarget(link.url, input.secretOrCode === "code" ? code : link.secret);

  if (!target) throw new Error("Expected a pairing target");

  return pairWithSecret(target, {
    client: { kind: "mobile", version: "e2e" },
    deviceName: input.deviceName,
    platform: input.platform,
  });
}

function connectPhone(route: { url: string; token: string }): Phone {
  const states: TransportState[] = [];
  const connection = new EnvironmentConnection({
    route,
    client: { kind: "mobile", version: "e2e" },
    onState: (state) => states.push(state),
  });

  connection.start();

  return { states, connection };
}

async function shortenPairingTtl(desktop: { application(): ElectronApplication }, seconds: number) {
  await desktop.application().evaluate(({ BrowserWindow, ipcMain }, ttlSeconds) => {
    const registry = Object.getOwnPropertyDescriptor(ipcMain, "_invokeHandlers")?.value;

    if (!(registry instanceof Map))
      throw new Error("Electron no longer exposes its invoke handlers");

    for (const window of BrowserWindow.getAllWindows())
      window.webContents.ipc.handle("chef:command", (event, command) =>
        registry.get("chef:command")(
          event,
          command.type === "start-pairing" ? { ...command, ttlSeconds } : command,
        ),
      );
  }, seconds);
}

const phones: Phone[] = [];
const held: Array<Server | null> = [];

test.afterEach(() => {
  for (const phone of phones.splice(0)) phone.connection.stop();
  for (const server of held.splice(0)) server?.close();
});

test("a phone pairs, is renamed and revoked through the real daemon on loopback", async () => {
  test.setTimeout(300_000);
  const shots = process.env.CHEF_DEVICES_SHOTS;
  const port = await freePort();

  held.push(await holdPort(8787));

  await withDesktop(async (desktop) => {
    let window = await desktop.launch({ CHEF_DAEMON_LOOPBACK_ONLY: "1" });
    const shot = async (name: string, clip?: Locator) => {
      await settle(window);
      await desktop.screenshot(
        shots ? path.join(shots, `${name}.png`) : test.info().outputPath(`${name}.png`),
        clip,
      );
    };

    await desktop.resize(1440, 900);
    await window.getByRole("link", { name: "Settings", exact: true }).click();
    await window.getByRole("link", { name: "Appearance", exact: true }).click();
    await window
      .getByRole("group", { name: "Color theme" })
      .getByRole("button", { name: "Dark", exact: true })
      .click();

    await window.getByRole("link", { name: "General", exact: true }).click();
    await window.getByRole("button", { name: /^Rename / }).click();
    await window.getByLabel("Name for this computer").fill("mac-maison");
    await window.getByRole("button", { name: "Save name" }).click();

    await expect(window.getByTestId("machine-name")).toHaveText("mac-maison");

    await window.getByRole("link", { name: "Devices", exact: true }).click();

    const listen = window.getByRole("switch", { name: "Listen on the network" });
    const status = window.getByTestId("listener-status");
    const network = window.getByTestId("network-access");
    const pair = window.getByRole("button", { name: "Pair a device" });
    const rows = window.getByRole("list", { name: "Paired devices" }).getByTestId("device-row");

    await expect(status).toHaveText(
      "Off. When on, Chef listens on this computer for an https proxy:127.0.0.1:8787",
    );

    await expect(pair).toBeDisabled();

    await shot("desktop-d1-off");

    await listen.click();

    await expect(network.getByRole("alert")).toContainText(
      "Port 8787 is already in use on 127.0.0.1",
    );

    await expect(network.getByRole("alert")).toContainText(
      "Pick another port, then turn listening on.",
    );

    await expect(listen).not.toBeChecked();
    await expect(network.getByLabel("Port")).toHaveAttribute("aria-invalid", "true");

    await shot("desktop-e1-port-in-use", network);

    await network.getByLabel("Port").fill(String(port));
    await network.getByLabel("Port").press("Enter");
    await listen.click();

    await expect(listen).toBeChecked();
    await expect(status).toHaveText(`Listening on 127.0.0.1:${port}`);
    await expect(
      network.getByRole("radio", { name: /^Localhost behind an https proxy/ }),
    ).toBeChecked();

    await expect(network.getByRole("radio", { name: /^NetBird/ })).toBeDisabled();
    await expect(network.getByRole("radio", { name: /^Local network/ })).toBeDisabled();
    await expect(window.getByText("No device yet. Pair your phone with a QR code.")).toBeVisible();

    await pair.click();

    const pairDialog = window.getByRole("dialog");

    await expect(pairDialog.getByRole("heading", { name: "Pair a device" })).toBeVisible();
    await expect(pairDialog).toContainText(`Reaches 127.0.0.1:${port}`);

    await shot("desktop-d3-access");
    await pairDialog.getByRole("button", { name: "Create code" }).click();

    await expect(pairDialog.getByRole("heading", { name: "Scan with your phone" })).toBeVisible();
    await expect(pairDialog.getByTestId("pairing-countdown")).toHaveText(/^(5:00|4:5\d)$/);
    await expect(pairDialog.getByRole("img", { name: "Pairing QR code" })).toBeVisible();
    await expect(pairDialog.getByTestId("pairing-code")).toHaveText(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    await expect(pairDialog.getByText("Waiting for a scan")).toBeVisible();

    await shot("desktop-d4-qr");

    const iphone = await pairPhone(window, {
      secretOrCode: "code",
      deviceName: "iPhone de Romain",
      platform: { os: "ios", osVersion: "26.0", model: "iPhone" },
    });

    expect(iphone.route.token).toMatch(/^cdt_/);
    expect(iphone.machine.name).toBe("mac-maison");

    await expect(
      pairDialog.getByRole("heading", { name: "iPhone de Romain is paired" }),
    ).toBeVisible();

    await expect(pairDialog.getByLabel("Name on this computer")).toBeFocused();
    await expect(pairDialog).toContainText("iPhone · iOS 26.0");

    await shot("desktop-d5-connected");
    await pairDialog.getByRole("button", { name: "Done" }).click();

    await expect(pairDialog).toBeHidden();
    await expect(rows).toHaveCount(1);

    phones.push(connectPhone(iphone.route));

    await expect(rows.nth(0)).toContainText("Online via 127.0.0.1");
    await expect(rows.nth(0)).toContainText("iOS 26.0");

    await shot("desktop-d5-connected-real");

    await pair.click();
    await pairDialog.getByRole("checkbox", { name: /^Terminal/ }).check();
    await pairDialog.getByRole("button", { name: "Create code" }).click();

    await expect(pairDialog.getByText("Waiting for a scan")).toBeVisible();

    const pixel = await pairPhone(window, {
      secretOrCode: "secret",
      deviceName: "Pixel 8 (test)",
      platform: { os: "android", osVersion: "16", model: "Pixel 8" },
    });

    expect(pixel.device.scopes).toEqual(["read", "operate", "terminal"]);

    await expect(
      pairDialog.getByRole("heading", { name: "Pixel 8 (test) is paired" }),
    ).toBeVisible();

    await pairDialog.getByRole("button", { name: "Done" }).click();

    const pixelPhone = connectPhone(pixel.route);

    phones.push(pixelPhone);

    await expect(rows).toHaveCount(2);
    await expect(window.getByText("Online via 127.0.0.1")).toHaveCount(2);
    await expect(rows.filter({ hasText: "Pixel 8 (test)" })).toContainText("Android 16");
    await expect(rows.filter({ hasText: "Pixel 8 (test)" })).toContainText("terminal");

    await desktop.resize(1440, 1340);
    await shot("desktop-d2-on");
    await desktop.resize(1440, 900);

    await window.getByRole("button", { name: "Actions for iPhone de Romain" }).click();

    await expect(window.getByRole("menuitem", { name: "Rename" })).toBeVisible();

    await shot("desktop-d6-actions");
    await window.getByRole("menuitem", { name: "Rename" }).click();

    const rename = window.getByLabel("Name for iPhone de Romain");

    await expect(rename).toBeFocused();

    await rename.fill("iPhone cuisine");
    await shot("desktop-d7-rename");
    await rename.press("Enter");

    await expect(rows.filter({ hasText: "iPhone cuisine" })).toHaveCount(1);
    await expect(window.getByRole("button", { name: "Actions for iPhone cuisine" })).toBeFocused();

    await window.getByRole("button", { name: "Actions for Pixel 8 (test)" }).click();
    await window.getByRole("menuitem", { name: "Revoke access…" }).click();

    const revoke = window.getByRole("alertdialog", { name: "Revoke Pixel 8 (test)?" });

    await expect(revoke).toContainText(
      "Its token stops working now and its open connections close, terminal included. Missions keep running on mac-maison. To use this phone again, pair it again.",
    );

    await shot("desktop-d8-revoke");
    await revoke.getByRole("button", { name: "Revoke Pixel 8 (test)" }).click();

    await expect(revoke).toBeHidden();
    await expect(rows).toHaveCount(1);
    await expect.poll(() => pixelPhone.connection.state).toBe("revoked");

    await listen.click();

    const stop = window.getByRole("alertdialog", { name: "Stop listening on the network?" });

    await expect(stop).toContainText(
      "1 paired device loses access to mac-maison, and iPhone cuisine is connected right now. It stays paired and reconnects when you turn this back on.",
    );

    await shot("desktop-e4-stop-listening");
    await stop.getByRole("button", { name: "Stop listening" }).click();

    await expect(stop).toBeHidden();
    await expect(listen).not.toBeChecked();
    await expect(rows.nth(0)).toContainText("Last seen today at");
    await expect.poll(() => phones[0]?.connection.state).not.toBe("connected");

    await listen.click();

    await expect(status).toHaveText(`Listening on 127.0.0.1:${port}`);

    phones[0]?.connection.retryNow();

    await expect(rows.nth(0)).toContainText("Online via 127.0.0.1");

    await shortenPairingTtl(desktop, 30);
    await pair.click();
    await pairDialog.getByRole("button", { name: "Create code" }).click();

    await expect(pairDialog.getByTestId("pairing-countdown")).toHaveText(/^0:[23]\d$/);
    await expect(pairDialog.getByText("Nobody scanned this code")).toBeVisible({
      timeout: 40_000,
    });

    await expect(pairDialog.getByRole("img", { name: "Expired pairing QR code" })).toBeVisible();
    await expect(pairDialog).toContainText("A new one keeps the same access: read, operate.");

    await shot("desktop-e3-expired");
    await pairDialog.getByRole("button", { name: "New code" }).click();

    await expect(pairDialog.getByText("Waiting for a scan")).toBeVisible();

    await pairDialog.getByRole("button", { name: "Cancel" }).click();

    await expect(pairDialog).toBeHidden();

    await network.getByLabel("Public https URL").fill("http://mac-maison.home.arpa");
    await network.getByRole("button", { name: "Use this URL" }).click();

    await expect(network.getByRole("alert")).toContainText(
      "A phone refuses plain http outside NetBird, Tailscale or localhost",
    );

    await shot("desktop-e2-unsafe-address", network);

    for (const phone of phones) phone.connection.stop();
    await desktop.close();
    await desktop.stopDaemon();

    const database = new DatabaseSync(path.join(desktop.dataDirectory, "chef.sqlite"));

    database
      .prepare(
        "UPDATE remote_listener SET enabled = 1, host = ?, port = ?, public_url = NULL WHERE singleton = 1",
      )
      .run("100.92.41.17", port);

    database.close();

    window = await desktop.launch();
    await desktop.resize(1440, 900);
    await openDevices(window);

    const downNetwork = window.getByTestId("network-access");

    await expect(downNetwork).toContainText("Unreachable");
    await expect(window.getByTestId("listener-status")).toHaveText(
      /^The overlay network is down on this computer: 100\.92\.41\.17 is gone since \d\d:\d\d\.$/,
    );

    await expect(window.getByRole("button", { name: "Retry now" })).toBeVisible();

    await shot("desktop-e5-unreachable", downNetwork);

    await window.getByRole("button", { name: "Retry now" }).click();

    await expect(downNetwork.getByRole("alert")).toHaveText(
      "100.92.41.17 isn't an address of this computer right now. Check that the overlay network is up.",
    );

    await expect(window.getByRole("switch", { name: "Listen on the network" })).toBeChecked();

    await desktop.close();
  });
});
