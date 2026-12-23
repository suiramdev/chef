import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import path from "node:path";

import { expect } from "@playwright/test";
import { Schema } from "effect";
import type { Page } from "playwright";

import type { DesktopFixture } from "./desktop-fixture";

const entry = path.resolve(process.cwd(), "../team/dist/index.js");

export type TeamHost = {
  readonly address: string;
  start(): Promise<void>;
  stop(): Promise<void>;
  setupCode(): string;
};

export async function freePort(): Promise<number> {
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
