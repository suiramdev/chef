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

import { withDesktop, openFooterLink } from "./desktop-fixture";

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

type Phone = {
  readonly states: TransportState[];
  readonly connection: EnvironmentConnection;
};

const here = process.platform === "darwin" ? "this Mac" : "this computer";
const shots = process.env.CHEF_DEVICES_SHOTS;
const phones: Phone[] = [];
const held: Array<Server | null> = [];

async function openDevices(window: Page) {
  await openFooterLink(window, "Settings");
  await window.getByRole("link", { name: "Connections", exact: true }).click();

  await expect(window.getByRole("heading", { name: "Connections", level: 1 })).toBeVisible();
}

async function settle(window: Page) {
  await window.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.timeline instanceof DocumentTimeline &&
            animation.effect?.getTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => animation)),
    ),
  );
}

test("Settings > Connections shows the first-run state", async () => {
  await withDesktop(async (desktop) => {
    const window = await desktop.launch({ CHEF_DAEMON_LOOPBACK_ONLY: "1" });

    await openDevices(window);

    await expect(
      window.getByText(`Phones and computers that can use Chef on ${here}.`),
    ).toBeVisible();

    await expect(window.getByText("No devices yet")).toBeVisible();
    await expect(
      window.getByRole("switch", { name: "Let paired devices connect" }),
    ).not.toBeChecked();

    await expect(window.getByTestId("listener-status")).toHaveText(
      `Off. Only ${here} can use Chef here.`,
    );

    await window.getByRole("link", { name: "Connections", exact: true }).focus();
    await window.keyboard.press("Enter");

    await expect(window).toHaveURL(/#\/settings\/connections$/);

    for (const old of ["devices", "servers"]) {
      await window.evaluate((page) => {
        location.hash = `#/settings/${page}`;
      }, old);

      await expect(window).toHaveURL(/#\/settings\/connections$/);
    }

    await desktop.close();
  });
});

test("Pair a device turns connections on first, then shows a code for the chosen address", async () => {
  const port = await freePort();

  held.push(await holdPort(8787));

  await withDesktop(async (desktop) => {
    const window = await desktop.launch({ CHEF_DAEMON_LOOPBACK_ONLY: "1" });
    const shot = async (name: string) => {
      if (!shots) return;
      await settle(window);
      await desktop.screenshot(path.join(shots, `${name}.png`));
    };

    await openDevices(window);
    await shot("devices-first-run");
    await window.getByRole("button", { name: "Pair a device" }).click();

    const network = window.getByRole("dialog", { name: `Let devices connect to ${here}?` });
    const dialog = window.getByRole("dialog");

    await expect(network).toContainText("Chef found no private network.");
    await expect(dialog.getByRole("radio", { name: /^Your own https address/ })).toBeChecked();
    await expect(dialog.getByRole("radio", { name: /^NetBird/ })).toBeDisabled();
    await expect(dialog.getByRole("radio", { name: /^Tailscale/ })).toBeDisabled();

    const next = dialog.getByRole("button", { name: "Turn on and show code" });

    await next.click();

    await expect(dialog.getByRole("alert")).toContainText("Enter the https address");

    await dialog.getByRole("textbox", { name: "Https address" }).fill("https://chef.example.com");
    await next.click();

    await expect(dialog.getByRole("alert")).toContainText("already uses port 8787");

    await shot("devices-pair-network");
    await dialog.getByLabel("Port").fill(String(port));
    await next.click();

    await expect(dialog.getByRole("img", { name: "Pairing QR code" })).toBeVisible();
    await expect(dialog.getByTestId("pairing-typed")).toHaveCount(0);

    await dialog.getByRole("button", { name: /^More options/ }).click();

    await expect(dialog.getByTestId("pairing-typed")).toContainText("https://chef.example.com");

    await dialog.getByRole("button", { name: "Cancel" }).click();

    await expect(dialog).toBeHidden();
    await expect(window.getByTestId("listener-status")).toHaveText(
      "On, at https://chef.example.com.",
    );

    await desktop.close();
  });
});

async function detectTailscale(desktop: { application(): ElectronApplication }, host: string) {
  await desktop.application().evaluate(({ BrowserWindow, ipcMain }, overlay) => {
    const registry = Object.getOwnPropertyDescriptor(ipcMain, "_invokeHandlers")?.value;

    if (!(registry instanceof Map))
      throw new Error("Electron no longer exposes its invoke handlers");

    const candidate = {
      host: overlay,
      kind: "overlay",
      network: "tailscale",
      interfaceName: "utun9",
      label: "Tailscale",
    };

    for (const window of BrowserWindow.getAllWindows())
      window.webContents.ipc.handle("chef:command", async (event, command) => {
        const enabling = command.type === "enable-remote-listener" && command.host === overlay;
        const reply = await registry.get("chef:command")(
          event,
          enabling ? { ...command, host: "127.0.0.1" } : command,
        );

        if (!reply?.listener) return reply;

        return {
          ...reply,
          listener: {
            ...reply.listener,
            host: enabling ? overlay : reply.listener.host,
            candidates: [...reply.listener.candidates, candidate],
          },
        };
      });
  }, host);
}

test("the first pairing only asks to confirm when one network is detected", async () => {
  const port = await freePort();

  await withDesktop(async (desktop) => {
    const window = await desktop.launch({ CHEF_DAEMON_LOOPBACK_ONLY: "1" });

    await detectTailscale(desktop, "100.92.41.17");
    await openDevices(window);
    await window.getByRole("button", { name: "Pair a device" }).click();

    const dialog = window.getByRole("dialog");
    const settings = dialog.getByRole("button", { name: /^Network and port/ });

    await expect(dialog).toContainText("Through Tailscale");
    await expect(settings).toHaveAttribute("aria-expanded", "false");
    await expect(dialog.getByRole("radio")).toHaveCount(0);

    if (shots) {
      await settle(window);
      await desktop.screenshot(path.join(shots, "devices-pair-detected.png"));
    }

    await settings.click();

    await expect(dialog.getByRole("radio", { name: /^Tailscale/ })).toBeChecked();

    if (shots) {
      await settle(window);
      await desktop.screenshot(path.join(shots, "devices-pair-detected-open.png"));
    }

    await dialog.getByLabel("Port").fill(String(port));
    await dialog.getByRole("button", { name: "Turn on and show code" }).click();

    await expect(dialog.getByRole("heading", { name: "Pair a device" })).toBeVisible();
    await expect(dialog).toContainText("The other device must be on your Tailscale network.");
    await expect(dialog.getByRole("img", { name: "Pairing QR code" })).toBeVisible();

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

    const listen = window.getByRole("switch", { name: "Let paired devices connect" });

    await expect(listen).toBeChecked();
    await expect(listen).toBeDisabled();
    await expect(window.getByText("From CHEF_DAEMON_TCP")).toBeVisible();
    await expect(window.getByTestId("listener-status")).toHaveText(`On, at 127.0.0.1:${port}.`);

    const pair = window.getByRole("button", { name: "Pair a device" });

    await expect(pair).toBeEnabled();

    await window.getByRole("link", { name: "Connections", exact: true }).focus();

    const focused = () => pair.evaluate((node) => node === document.activeElement);

    for (let step = 0; step < 40 && !(await focused()); step++) await window.keyboard.press("Tab");

    await expect(pair).toBeFocused();

    await window.keyboard.press("Enter");

    const dialog = window.getByRole("dialog", { name: "Pair a device" });

    await expect(dialog).toBeVisible();

    const options = dialog.getByRole("button", { name: /^More options/ });

    await expect(options).toHaveAccessibleName(/Can read and operate/);
    await expect(options).toHaveAttribute("aria-expanded", "false");

    await options.focus();
    await window.keyboard.press("Enter");

    await expect(options).toHaveAttribute("aria-expanded", "true");

    const code = dialog.getByTestId("pairing-code");
    const access = dialog.getByRole("combobox", { name: "This device can" });

    await expect(access).toHaveText("Read and operate");
    await expect(code).toHaveText(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);

    const first = await code.textContent();

    await access.focus();
    await window.keyboard.press("Enter");

    await expect(window.getByRole("option", { name: /^Read and operate/ })).toBeFocused();

    await window.keyboard.press("End");

    await expect(window.getByRole("option", { name: /^Custom/ })).toBeFocused();

    await window.keyboard.press("Enter");

    const custom = window.getByRole("dialog", { name: "Custom access" });
    const terminal = custom.getByRole("checkbox", { name: /^Terminal/ });

    await expect(custom.getByRole("checkbox", { name: /^Read/ })).toBeDisabled();
    await expect(custom.getByRole("checkbox", { name: /^Operate/ })).toBeChecked();

    for (const name of ["Git", "Terminal", "Settings"])
      await expect(
        custom.getByRole("checkbox", { name: new RegExp(`^${name}`) }),
      ).not.toBeChecked();

    await terminal.focus();
    await window.keyboard.press("Space");

    await expect(terminal).toBeChecked();

    await window.keyboard.press("Enter");

    await expect(access).toHaveText("Custom");
    await expect(code).toHaveText(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    await expect(code).not.toHaveText(first ?? "");

    expect(await copyLink(window)).toMatch(
      new RegExp(`^chef://pair\\?env=http%3A%2F%2F127\\.0\\.0\\.1%3A${port}#cps_`),
    );

    await window.keyboard.press("Escape");

    await expect(dialog).toBeHidden();
    await expect(pair).toBeFocused();

    await desktop.close();
  });
});

async function holdPort(port: number): Promise<Server | null> {
  const server = createServer();
  const held = once(server, "listening").then(
    () => server,
    () => null,
  );

  server.listen(port, "127.0.0.1");

  return held;
}

async function copyLink(window: Page): Promise<string> {
  await window.evaluate(() => {
    navigator.clipboard.writeText = async (text) => {
      document.documentElement.dataset.copied = text;
    };
  });

  await window.getByRole("dialog").getByRole("button", { name: "Copy link" }).click();

  await expect(window.getByRole("button", { name: "Link copied" })).toBeVisible();

  return window.evaluate(() => document.documentElement.dataset.copied ?? "");
}

async function openOptions(window: Page) {
  const options = window.getByRole("button", { name: /^(More options|Type it instead)/ });

  if ((await options.getAttribute("aria-expanded")) === "false") await options.click();
}

async function pairPhone(
  window: Page,
  input: { secretOrCode: "code" | "secret"; deviceName: string; platform: DevicePlatform },
) {
  const dialog = window.getByRole("dialog");

  await openOptions(window);

  const link = parsePairLink(await copyLink(window));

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

async function chooseAccess(window: Page, name: string) {
  await window.getByRole("combobox", { name: "This device can" }).click();
  await window.getByRole("option", { name: new RegExp(`^${name}`) }).click();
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

test.afterEach(() => {
  for (const phone of phones.splice(0)) phone.connection.stop();
  for (const server of held.splice(0)) server?.close();
});

test("a phone pairs, is renamed and revoked through the real daemon on loopback", async () => {
  test.setTimeout(300_000);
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
    await openFooterLink(window, "Settings");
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

    await window.getByRole("link", { name: "Connections", exact: true }).click();

    const listen = window.getByRole("switch", { name: "Let paired devices connect" });
    const status = window.getByTestId("listener-status");
    const network = window.getByTestId("network-access");
    const pair = window.getByRole("button", { name: "Pair a device" });
    const rows = window.getByRole("list", { name: "Paired devices" }).getByTestId("device-row");

    await expect(status).toHaveText(`Off. Only ${here} can use Chef here.`);

    await shot("desktop-d1-off");

    await listen.click();

    await expect(network.getByRole("alert")).toContainText("already uses port 8787");
    await expect(status).toHaveText("Off. Port 8787 isn't available.");
    await expect(listen).not.toBeChecked();
    await expect(network.getByLabel("Port")).toHaveAttribute("aria-invalid", "true");

    await shot("desktop-e1-port-in-use", network);

    await network.getByLabel("Port").fill(String(port));
    await network.getByLabel("Port").press("Enter");
    await listen.click();

    await expect(listen).toBeChecked();
    await expect(status).toHaveText(`On, at 127.0.0.1:${port}.`);
    await expect(network.getByRole("combobox", { name: "Network" })).toHaveText(
      "Your own https address",
    );

    await expect(window.getByText("No devices yet")).toBeVisible();

    await pair.click();

    const pairDialog = window.getByRole("dialog");

    await expect(pairDialog.getByRole("heading", { name: "Pair a device" })).toBeVisible();

    await openOptions(window);

    await expect(pairDialog.getByTestId("pairing-typed")).toContainText(`127.0.0.1:${port}`);
    await expect(pairDialog.getByTestId("pairing-countdown")).toHaveText(/^(5:00|4:5\d)$/);
    await expect(pairDialog.getByRole("img", { name: "Pairing QR code" })).toBeVisible();
    await expect(pairDialog.getByText("Waiting for your device")).toBeVisible();

    await shot("desktop-d4-options");
    await pairDialog.getByRole("combobox", { name: "This device can" }).click();
    await shot("desktop-d3-access");
    await window.getByRole("option", { name: /^Read and operate/ }).click();

    await expect(pairDialog.getByText("Waiting for your device")).toBeVisible();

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

    await expect(pairDialog.getByLabel("Name")).toBeFocused();
    await expect(pairDialog).toContainText(`Can read and operate on ${here}.`);

    await shot("desktop-d5-connected");
    await pairDialog.getByRole("button", { name: "Done" }).click();

    await expect(pairDialog).toBeHidden();
    await expect(rows).toHaveCount(1);

    phones.push(connectPhone(iphone.route));

    await expect(rows.nth(0)).toContainText("Online");
    await expect(rows.nth(0)).toContainText("Can read and operate");

    await shot("desktop-d5-connected-real");

    await pair.click();

    await expect(pairDialog.getByText("Waiting for your device")).toBeVisible();

    await shot("desktop-d4-qr");
    await openOptions(window);
    await chooseAccess(window, "Full access");

    await expect(pairDialog.getByText("Waiting for your device")).toBeVisible();

    const pixel = await pairPhone(window, {
      secretOrCode: "secret",
      deviceName: "Pixel 8 (test)",
      platform: { os: "android", osVersion: "16", model: "Pixel 8" },
    });

    expect(pixel.device.scopes).toEqual(["read", "operate", "git", "terminal", "admin"]);

    await expect(
      pairDialog.getByRole("heading", { name: "Pixel 8 (test) is paired" }),
    ).toBeVisible();

    await pairDialog.getByRole("button", { name: "Done" }).click();

    const pixelPhone = connectPhone(pixel.route);

    phones.push(pixelPhone);

    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "Online" })).toHaveCount(2);
    await expect(rows.filter({ hasText: "Pixel 8 (test)" })).toContainText("Full access");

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
    await window.getByRole("menuitem", { name: "Change access…" }).click();

    await expect(
      pairDialog.getByRole("heading", { name: "Change access for Pixel 8 (test)" }),
    ).toBeVisible();

    await chooseAccess(window, "Only read");

    await expect(pairDialog.getByText("Waiting for your device")).toBeVisible();

    await shot("desktop-d9-change-access");

    const reader = await pairPhone(window, {
      secretOrCode: "secret",
      deviceName: "Pixel again",
      platform: { os: "android", osVersion: "16", model: "Pixel 8" },
    });

    expect(reader.device.scopes).toEqual(["read"]);

    await pairDialog.getByRole("button", { name: "Done" }).click();

    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "Pixel 8 (test)" })).toContainText("Can only read");
    await expect.poll(() => pixelPhone.connection.state).toBe("revoked");

    await window.getByRole("button", { name: "Actions for Pixel 8 (test)" }).click();
    await window.getByRole("menuitem", { name: "Remove device…" }).click();

    const remove = window.getByRole("alertdialog", { name: "Remove Pixel 8 (test)?" });

    await expect(remove).toContainText(`It loses access to ${here} now.`);

    await shot("desktop-d8-remove");
    await remove.getByRole("button", { name: "Remove device" }).click();

    await expect(remove).toBeHidden();
    await expect(rows).toHaveCount(1);

    await listen.click();

    const stop = window.getByRole("alertdialog", { name: "Stop letting devices connect?" });

    await expect(stop).toContainText(
      "iPhone cuisine is connected and will be cut off. Your device stays paired and connects again when you turn this back on.",
    );

    await shot("desktop-e4-stop-listening");
    await stop.getByRole("button", { name: "Turn off" }).click();

    await expect(stop).toBeHidden();
    await expect(listen).not.toBeChecked();
    await expect(rows.nth(0)).toContainText("Last seen today at");
    await expect.poll(() => phones[0]?.connection.state).not.toBe("connected");

    await listen.click();

    await expect(status).toHaveText(`On, at 127.0.0.1:${port}.`);

    phones[0]?.connection.retryNow();

    await expect(rows.nth(0)).toContainText("Online");

    await shortenPairingTtl(desktop, 30);
    await pair.click();

    await expect(pairDialog.getByTestId("pairing-countdown")).toHaveText(/^0:[23]\d$/);
    await expect(pairDialog.getByText("Nobody used this code in time")).toBeVisible({
      timeout: 40_000,
    });

    await expect(pairDialog.getByRole("img", { name: "Expired pairing QR code" })).toBeVisible();
    await expect(pairDialog.getByRole("button", { name: /^More options/ })).toHaveAccessibleName(
      /Can read and operate/,
    );

    await shot("desktop-e3-expired");
    await pairDialog.getByRole("button", { name: "New code" }).click();

    await expect(pairDialog.getByText("Waiting for your device")).toBeVisible();

    await pairDialog.getByRole("button", { name: "Cancel" }).click();

    await expect(pairDialog).toBeHidden();

    await network.getByLabel("Https address").fill("http://mac-maison.home.arpa");
    await network.getByRole("button", { name: "Use this address" }).click();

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

    const down = window.getByTestId("network-down");

    await expect(down).toContainText(`Devices can't reach ${here}`);
    await expect(down).toContainText(/The network stopped at \d\d:\d\d\./);
    await expect(window.getByTestId("listener-status")).toHaveText(
      `On, but 100.92.41.17 isn't available on ${here}.`,
    );

    await shot("desktop-e5-unreachable");
    await down.getByRole("button", { name: "Try again" }).click();

    await expect(down).toContainText(
      "100.92.41.17 isn't an address of this computer right now. Check that the overlay network is up.",
    );

    await expect(window.getByRole("switch", { name: "Let paired devices connect" })).toBeChecked();

    await desktop.close();
  });
});
