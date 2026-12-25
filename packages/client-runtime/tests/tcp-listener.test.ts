/// <reference types="bun-types" />

import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { protocolVersion } from "@chef/protocol";
import { Schema } from "effect";
import WebSocket from "ws";

import { EnvironmentConnection, RequestFailed, type TransportState } from "../src/connection";

const daemonEntry = resolve(import.meta.dir, "../../../apps/daemon/dist/index.js");
const token = randomBytes(32).toString("base64url");
const port = 20_000 + Math.floor(Math.random() * 20_000);
const url = `http://127.0.0.1:${port}`;
const dataDir = mkdtempSync(join(tmpdir(), "chef-tcp-"));
let daemon: ChildProcess | undefined;

function waitFor(state: TransportState, connection: EnvironmentConnection): Promise<void> {
  const { promise, resolve: done, reject } = Promise.withResolvers<void>();
  const started = Date.now();
  const poll = () => {
    if (connection.state === state) done();
    else if (Date.now() - started > 10_000) reject(new Error(`Still ${connection.state}`));
    else setTimeout(poll, 50);
  };

  poll();

  return promise;
}

function rawSocket(
  headers: Record<string, string>,
  commands: ReadonlyArray<unknown> = [{ type: "snapshot" }],
): Promise<{ opened: boolean; replies: string[] }> {
  const { promise, resolve: done } = Promise.withResolvers<{
    opened: boolean;
    replies: string[];
  }>();

  const replies: string[] = [];
  const socket = new WebSocket(`ws://127.0.0.1:${port}/`, { headers });
  let opened = false;
  socket.on("open", () => {
    opened = true;
    commands.forEach((command, index) =>
      socket.send(JSON.stringify({ id: String(index + 1), command })),
    );
  });

  socket.on("message", (data) => {
    replies.push(String(data));

    if (replies.length === commands.length) socket.close();
  });

  socket.on("error", () => undefined);
  socket.on("close", () => done({ opened, replies }));

  return promise;
}

beforeAll(async () => {
  if (!existsSync(daemonEntry))
    throw new Error("The daemon isn't built: run `bun run test` here, which builds it first");

  daemon = spawn(process.env.CHEF_NODE_EXECUTABLE ?? "node", [daemonEntry], {
    env: {
      ...process.env,
      CHEF_CONNECTOR_CATALOG_URL: "http://127.0.0.1:9/catalog.json",
      CHEF_MARKETPLACE_URL: "http://127.0.0.1:9/marketplace.json",
      CHEF_DATA_DIR: dataDir,
      CHEF_PROJECTS_DIR: join(dataDir, "projects"),
      CHEF_DAEMON_TCP: `127.0.0.1:${port}`,
      CHEF_DAEMON_TOKEN: token,
    },
    stdio: "ignore",
  });

  for (let attempt = 0; attempt < 100; attempt += 1) {
    const ready = await fetch(`${url}/v1/ws-ticket`, { method: "POST" }).then(
      (response) => response.status === 401,
      () => false,
    );

    if (ready) return;
    await Bun.sleep(100);
  }

  throw new Error("Daemon TCP listener never came up");
});

afterAll(() => {
  daemon?.kill("SIGTERM");
  rmSync(dataDir, { recursive: true, force: true });
});

test("a wrong token is refused for tickets, upgrades and the client runtime", async () => {
  const ticket = await fetch(`${url}/v1/ws-ticket`, {
    method: "POST",
    headers: { Authorization: "Bearer not-the-token" },
  });

  expect(ticket.status).toBe(401);

  const upgrade = await rawSocket({ Authorization: "Bearer not-the-token" });

  expect(upgrade.opened).toBe(false);

  const connection = new EnvironmentConnection({
    route: { url, token: "not-the-token" },
    client: { kind: "cli", version: "test" },
  });

  connection.start();
  await waitFor("unauthorized", connection);
  connection.stop();
});

test("a foreign browser origin is refused", async () => {
  const response = await fetch(`${url}/v1/ws-ticket`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Origin: "https://evil.example" },
  });

  expect(response.status).toBe(403);
});

test("the token connects, says hello, lists missions and is scoped to read and operate", async () => {
  const connection = new EnvironmentConnection({
    route: { url, token },
    client: { kind: "cli", version: "test" },
  });

  connection.start();
  await waitFor("connected", connection);

  expect(connection.hello?.protocolVersion).toBe(protocolVersion);
  expect(connection.hello?.environmentId).toMatch(/^[0-9a-f-]{36}$/);
  expect(connection.hello?.scopes).toEqual(["read", "operate"]);
  expect(connection.hello?.capabilities["tcp-listener"]).toBe(true);

  const { snapshot } = await connection.call({ type: "snapshot" }, "snapshot");

  expect(Array.isArray(snapshot.missions)).toBe(true);
  expect(snapshot.machine.id).toBe(connection.hello?.environmentId ?? "");

  const refused = connection.call({ type: "rename-machine", name: "Nope" }, "snapshot");

  await expect(refused).rejects.toBeInstanceOf(RequestFailed);
  await expect(refused).rejects.toThrow("isn't allowed");

  const refusal = await connection.request({ type: "rename-machine", name: "Nope" });

  expect(refusal).toMatchObject({ type: "error", code: "forbidden" });
  expect((await connection.request({ type: "snapshot" })).type).toBe("snapshot");

  connection.stop();
});

test("a TCP client must send hello before anything else", async () => {
  const { opened, replies } = await rawSocket({ Authorization: `Bearer ${token}` });

  expect(opened).toBe(true);
  expect(JSON.parse(replies[0] ?? "{}")).toMatchObject({ type: "error", id: "1" });
  expect(replies[0]).toContain("hello");
});

test("an incompatible hello gets the daemon's version but no access", async () => {
  const { replies } = await rawSocket({ Authorization: `Bearer ${token}` }, [
    { type: "hello", protocolVersion: 99, client: { kind: "cli", version: "test" } },
    { type: "snapshot" },
  ]);

  const byId = new Map(
    replies.map((reply) => {
      const parsed = JSON.parse(reply);

      return [String(parsed.id), parsed];
    }),
  );

  expect(byId.get("1")).toMatchObject({ type: "hello", protocolVersion });
  expect(byId.get("2")).toMatchObject({ type: "error" });
  expect(byId.get("2")?.message).toContain("hello");
});

test("a ticket works once", async () => {
  const response = await fetch(`${url}/v1/ws-ticket`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });

  const { ticket } = Schema.decodeUnknownSync(Schema.Struct({ ticket: Schema.String }))(
    await response.json(),
  );

  const open = (address: string) =>
    new Promise<boolean>((done) => {
      const socket = new WebSocket(address);
      socket.on("open", () => {
        socket.close();
        done(true);
      });

      socket.on("error", () => done(false));
    });

  expect(await open(`ws://127.0.0.1:${port}/?ticket=${ticket}`)).toBe(true);
  expect(await open(`ws://127.0.0.1:${port}/?ticket=${ticket}`)).toBe(false);
});

test("the Unix socket keeps admin access without hello", () => {
  const script = `
    const WebSocket = require("ws");
    const { createConnection } = require("node:net");
    const socket = new WebSocket("ws://localhost/", {
      createConnection: () => createConnection(process.argv[1]),
    });
    socket.on("open", () => socket.send(JSON.stringify({
      id: "u1",
      command: { type: "create-project", name: "Local", sources: [] },
    })));
    socket.once("message", (data) => { process.stdout.write(String(data)); socket.close(); });
    socket.on("error", (error) => { console.error(error); process.exit(1); });
  `;

  const result = spawnSync(
    process.env.CHEF_NODE_EXECUTABLE ?? "node",
    ["-e", script, join(dataDir, "daemon.sock")],
    { cwd: import.meta.dir, encoding: "utf8", timeout: 10_000 },
  );

  expect(result.stderr).toBe("");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ id: "u1" });
  expect(result.stdout).not.toContain("isn't allowed");
});
