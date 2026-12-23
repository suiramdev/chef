import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import path from "node:path";

import { InviteCreated, inviteLink, SignedIn } from "@chef/protocol/team";
import { expect } from "@playwright/test";
import { Schema } from "effect";
import type { Page } from "playwright";

import { type DesktopFixture, openMoreLink } from "./desktop-fixture";
import { freePort } from "./free-port";

const entry = path.resolve(process.cwd(), "../team/dist/index.js");
export const teamPassword = "a long enough password";

export type TeamHost = {
  readonly address: string;
  start(): Promise<void>;
  stop(): Promise<void>;
  setupCode(): string;
};

export async function teamHost(
  directory: string,
  environment: Record<string, string> = {},
): Promise<TeamHost> {
  const port = await freePort();
  const address = `http://127.0.0.1:${port}`;
  let child: ChildProcess | undefined;
  let output = "";

  return {
    address,
    start: async () => {
      output = "";
      const started = spawn(
        process.env.CHEF_NODE_EXECUTABLE || "node",
        [
          entry,
          "serve",
          "--data-dir",
          path.join(directory, "team"),
          "--listen",
          `127.0.0.1:${port}`,
          "--url",
          address,
        ],
        {
          env: { PATH: process.env.PATH, HOME: directory, ...environment },
          stdio: ["ignore", "pipe", "inherit"],
        },
      );

      child = started;
      started.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });

      await expect.poll(() => output, { timeout: 15_000 }).toContain("Chef team host ready");
    },
    stop: async () => {
      if (!child || child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, "exit");

      child.kill("SIGTERM");
      await exited;
    },
    setupCode: () => {
      const code = /Setup code: (\S+)/.exec(output)?.[1];

      if (!code) throw new Error(`Expected a setup code in ${output}`);

      return code;
    },
  };
}

export async function capture(desktop: DesktopFixture, name: string): Promise<void> {
  const directory = process.env.CHEF_E2E_SCREENSHOT_DIR;

  if (!directory) return;
  const window = await desktop.application().firstWindow();
  const popups = window.locator('[role="dialog"], [role="alertdialog"], [data-sonner-toast]');

  await expect
    .poll(() =>
      popups.evaluateAll((elements) =>
        elements.every((element) => getComputedStyle(element).opacity === "1"),
      ),
    )
    .toBe(true);

  await desktop.screenshot(path.join(directory, `${name}.png`));
}

export async function openSettings(window: Page, page: "Team" | "Servers") {
  await openMoreLink(window, "Settings");

  await expect(window.getByRole("heading", { name: "General", level: 1 })).toBeVisible();

  await window.getByRole("link", { name: page, exact: true }).click();

  await expect(window.getByRole("heading", { name: page, level: 1 })).toBeVisible();
}

export async function setUpOverHttp(host: TeamHost): Promise<string> {
  const response = await fetch(`${host.address}/v1/sign-up`, {
    method: "POST",
    body: JSON.stringify({
      admission: { type: "setup", setupCode: host.setupCode(), teamName: "Kitchen" },
      name: "Ada",
      email: "ada@example.com",
      password: teamPassword,
      deviceName: "Test",
    }),
  });

  return Schema.decodeUnknownSync(SignedIn)(await response.json()).token;
}

export async function inviteOverHttp(
  host: TeamHost,
  token: string,
  email: string,
): Promise<string> {
  const response = await fetch(`${host.address}/v1/invites`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ email, role: "member" }),
  });

  const { secret } = Schema.decodeUnknownSync(InviteCreated)(await response.json());

  return inviteLink(host.address, secret);
}

export async function launchWithKeychain(
  desktop: DesktopFixture,
  environment: Record<string, string | undefined> = {},
): Promise<Page> {
  const window = await desktop.launch(environment);

  if (process.platform === "linux")
    await desktop.application().evaluate(({ safeStorage }) => {
      safeStorage.isEncryptionAvailable = () => true;
      safeStorage.getSelectedStorageBackend = () => "gnome_libsecret";
      safeStorage.encryptString = (text) => Buffer.from(text, "utf8").reverse();
      safeStorage.decryptString = (sealed) => Buffer.from(sealed).reverse().toString("utf8");
    });

  return window;
}
