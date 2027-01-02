import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { McpServer, McpServerStatus } from "@chef/domain";
import { Effect, Schema } from "effect";

import { McpServers } from "../../src/mcp/servers";
import { SecretStore } from "../../src/shared/secrets";
import { isolate } from "../controlled-agent";
import { startMcpOAuthServer } from "./mcp-oauth-server";

const echoServer = process.argv[2];

assert.ok(echoServer, "Pass the stdio MCP fixture server as the first argument.");

const directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-mcp-servers-")));

await isolate(directory);

const dataDirectory = path.join(directory, "data");
const filename = path.join(dataDirectory, "chef.sqlite");
const log = path.join(directory, "echo.log");
const stdioSecret = "stdio-secret-value";
const httpSecret = "http-secret-value";

const decodeStart = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ event: Schema.String, pid: Schema.Number })),
);

await mkdir(dataDirectory, { mode: 0o700 });

const fixture = await startMcpOAuthServer(httpSecret);
const database = await openDatabase(filename);

const secrets = new SecretStore({
  directory: dataDirectory,
  backend: "file",
  hasSealedSecrets: () => database.hasSealedSecrets(),
});

let wake = Promise.withResolvers<void>();
let reconfigured = 0;

const open = () =>
  new McpServers({
    database,
    secrets,
    dataDirectory,
    changed: () => {
      wake.resolve();
      wake = Promise.withResolvers<void>();
    },
    reconfigured: () => {
      reconfigured += 1;
    },
  });

const servers = open();

const find = async (name: string, from = servers) =>
  (await from.list()).find((server) => server.name === name);

async function until(
  name: string,
  ready: (status: McpServerStatus) => boolean,
): Promise<McpServer> {
  for (;;) {
    const changed = wake.promise;
    const server = await find(name);

    if (server && ready(server.status)) return server;
    await changed;
  }
}

const settled = (name: string) =>
  until(name, ({ type }) => !["unchecked", "checking", "signing-in"].includes(type));

async function authorization(name: string): Promise<URL> {
  const { status } = await until(
    name,
    (current) => current.type !== "signing-in" || current.url !== null,
  );

  assert.ok(status.type === "signing-in" && status.url, "The sign-in has a page to open.");

  return new URL(status.url);
}

const create = (
  name: string,
  transport: Parameters<McpServers["create"]>[0]["transport"],
  enabled = true,
) => servers.create({ name, description: "", transport, exposure: "direct", enabled });

const http = (at: string, key?: string) => ({
  type: "http" as const,
  url: `${fixture.base}/${at}`,
  headers: key === undefined ? [] : [{ name: "X-Api-Key", value: key }],
});

const connected = { type: "connected", tools: ["search", "fetch"] };

const alive = (pid: number): boolean =>
  Effect.runSync(
    Effect.try({ try: () => process.kill(pid, 0), catch: (cause) => cause }).pipe(
      Effect.orElseSucceed(() => false),
    ),
  );

async function check(): Promise<void> {
  await create("echo", {
    type: "stdio",
    command: process.execPath,
    args: [echoServer, log],
    cwd: null,
    env: [{ name: "MCP_SECRET", value: stdioSecret }],
  });

  await create("keyed", http("keyed", httpSecret));
  await create("wrong-key", http("keyed", "another-value"));
  await create("absent", { type: "stdio", command: "/missing/mcp", args: [], cwd: null, env: [] });
  await create("off", http("keyed", httpSecret), false);
  await create("remote", http("mcp"));

  const echo = await settled("echo");

  assert.deepEqual(echo.status, { type: "connected", tools: ["echo"] });
  assert.deepEqual(
    (await readFile(log, "utf8"))
      .trim()
      .split("\n")
      .map((line) => decodeStart(line))
      .map(({ event, pid }) => ({ event, alive: alive(pid) })),
    [{ event: "start", alive: false }],
    "A check leaves no process behind.",
  );

  assert.deepEqual((await settled("keyed")).status, connected, "Every page of tools is listed.");
  assert.equal((await settled("wrong-key")).status.type, "failed");
  assert.equal((await settled("absent")).status.type, "failed");
  assert.deepEqual((await find("off"))?.status, { type: "unchecked" });
  await assert.rejects(create("echo", http("keyed")), /already exists/);

  const listed = JSON.stringify(await servers.list());

  for (const secret of [stdioSecret, httpSecret])
    assert.ok(!listed.includes(secret), "The interface never receives a secret.");

  const session = await servers.session({
    type: "bot",
    bot: "Ops",
    servers: ["echo", "keyed", "off", "nowhere"],
  });

  assert.deepEqual(
    session.servers.map(({ name }) => name),
    ["echo", "keyed"],
  );

  assert.equal(session.errors.length, 2);
  assert.match(session.errors[0] ?? "", /"off", which is turned off/);
  assert.match(session.errors[1] ?? "", /"nowhere", which isn't set up/);

  const [stdio, keyed] = session.servers;

  assert.ok(stdio?.type === "stdio" && keyed?.type === "http");
  assert.deepEqual(stdio.env, { MCP_SECRET: stdioSecret });
  assert.deepEqual(await keyed.headers(), { "X-Api-Key": httpSecret });

  const unsigned = await settled("remote");

  assert.deepEqual(unsigned.status, { type: "sign-in-required" });
  assert.equal(unsigned.signedIn, false);

  await servers.signIn("remote");

  const refused = await authorization("remote");
  const callback = new URL(refused.searchParams.get("redirect_uri") ?? "");

  callback.searchParams.set("state", "guessed");
  callback.searchParams.set("code", "stolen");
  assert.equal((await fetch(callback)).status, 404, "Another page can't finish a sign-in.");
  assert.equal((await find("remote"))?.status.type, "signing-in");

  callback.searchParams.delete("code");
  callback.searchParams.set("state", refused.searchParams.get("state") ?? "");
  callback.searchParams.set("error", "access_denied");
  callback.searchParams.set("error_description", "You said no.");
  await fetch(callback);
  assert.deepEqual((await settled("remote")).status, { type: "failed", message: "You said no." });

  await servers.signIn("remote");
  await authorization("remote");
  servers.cancelSignIn("remote");
  assert.deepEqual((await settled("remote")).status, { type: "sign-in-required" });

  const before = reconfigured;

  await servers.signIn("remote");

  const page = await authorization("remote");

  assert.equal(page.origin + page.pathname, `${fixture.base}/authorize`);
  assert.equal(page.searchParams.get("client_id"), "chef-client");
  assert.equal(page.searchParams.get("code_challenge_method"), "S256");
  assert.deepEqual(fixture.registrations.at(-1), {
    client_name: "Chef",
    redirect_uris: [page.searchParams.get("redirect_uri")],
    token_endpoint_auth_method: "none",
  });

  assert.ok((await fetch(page)).ok);

  const signedIn = await settled("remote");

  assert.deepEqual(signedIn.status, connected);
  assert.equal(signedIn.signedIn, true);
  assert.equal(reconfigured, before + 1, "Open sessions connect again after a sign-in.");

  const restarted = open();

  assert.equal((await find("remote", restarted))?.signedIn, true, "A sign-in survives a restart.");

  const remote = (await restarted.session({ type: "enabled" })).servers.find(
    ({ name }) => name === "remote",
  );

  assert.ok(remote?.type === "http" && remote.oauth);
  assert.deepEqual(await remote.headers(), { authorization: `Bearer ${fixture.issued[0]}` });

  fixture.expireAccess();

  const refreshed = await Promise.all([remote.headers(true), remote.headers(true)]);

  assert.deepEqual(refreshed, [
    { authorization: `Bearer ${fixture.issued[2]}` },
    { authorization: `Bearer ${fixture.issued[2]}` },
  ]);

  assert.equal(fixture.refreshes(), 1, "Requests refused together share one refresh.");

  const stored = Buffer.concat(
    await Promise.all(
      (await readdir(dataDirectory))
        .filter((name) => name.startsWith("chef.sqlite"))
        .map((name) => readFile(path.join(dataDirectory, name))),
    ),
  );

  for (const secret of [stdioSecret, httpSecret, ...fixture.issued])
    assert.ok(!stored.includes(secret), "The database only holds sealed secrets.");

  const [credential] = await database.mcpOAuthCredentials();

  assert.ok(credential);
  await assert.rejects(
    secrets.open(credential.sealed, `mcp-oauth:echo:${credential.serverUrl}`),
    /doesn't open/,
    "A sign-in only opens for its own server.",
  );

  fixture.revoke();
  restarted.check("remote");

  for (;;) {
    const changed = wake.promise;
    const server = await find("remote", restarted);

    if (server?.status.type === "sign-in-required") break;
    assert.equal(server?.status.type, "checking");
    await changed;
  }

  await servers.signOut("remote");
  assert.equal((await find("remote"))?.signedIn, false);
  assert.deepEqual((await settled("remote")).status, { type: "sign-in-required" });
  assert.equal((await find("remote", open()))?.signedIn, false);

  servers.close();
  console.log(JSON.stringify({ mcp: "connected" }));
}

await check().finally(async () => {
  await database.close();
  fixture.close();
  await rm(directory, { recursive: true, force: true });
});
