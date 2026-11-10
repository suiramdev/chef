import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, mkdir, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { openDatabase } from "@chef/database";
import type { McpServer } from "@chef/domain";
import { fauxAssistantMessage, fauxProvider, type Message } from "@earendil-works/pi-ai";
import { Cause, Effect, Exit, Match, Option, Schema, Stream } from "effect";

import type { EngineEvent } from "../../src/engines/engine";
import { PiRuntime } from "../../src/engines/pi/runtime";
import { openPiSession } from "../../src/engines/pi/session";
import { McpServers } from "../../src/mcp/servers";
import { attempt, runPromise } from "../../src/shared/errors";
import { SecretStore } from "../../src/shared/secrets";

const JsonRpcRequest = Schema.Struct({
  id: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  method: Schema.String,
  params: Schema.optional(Schema.Struct({ protocolVersion: Schema.optional(Schema.String) })),
});

const decodeJsonRpcRequest = Schema.decodeUnknownSync(Schema.fromJsonString(JsonRpcRequest));

const decodeRegistration = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
);

const eventually = async <A>(
  find: () => Promise<A | undefined> | A | undefined,
  what: string,
  timeout = 30_000,
): Promise<A> => {
  const deadline = Date.now() + timeout;

  for (;;) {
    const found = await find();

    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);

    await delay(20);
  }
};

const declaredTools = (messages: readonly Message[]) => {
  const tools = new Set<string>();

  for (const message of messages) {
    if (message.role !== "system") continue;

    for (const tool of message.toolsAdded ?? []) tools.add(tool.name);
    for (const tool of message.toolsRemoved ?? []) tools.delete(tool.name);
  }

  return [...tools].sort();
};

const json = (
  response: ServerResponse,
  status: number,
  value: typeof Schema.Json.Type,
  headers: Record<string, string> = {},
) => {
  response.writeHead(status, { "content-type": "application/json", ...headers });
  response.end(JSON.stringify(value));
};

const accessToken = `access-${randomBytes(12).toString("hex")}`;
const refreshToken = `refresh-${randomBytes(12).toString("hex")}`;
const authorizationCode = `code-${randomBytes(12).toString("hex")}`;
const challenges = new Map<string, string>();
let base = "";

// SAFETY: a local authorization server and MCP endpoint stand in for a remote one; PKCE is checked so only the client that started the sign-in can redeem the code.
const authorizationServer = createServer((request, response) => {
  void (async () => {
    const url = new URL(request.url ?? "/", base);
    const chunks: Buffer[] = [];

    for await (const chunk of request) chunks.push(Buffer.from(chunk));

    const body = Buffer.concat(chunks).toString("utf8");

    if (url.pathname.startsWith("/.well-known/oauth-protected-resource"))
      return json(response, 200, { resource: `${base}/mcp`, authorization_servers: [base] });

    if (url.pathname === "/.well-known/oauth-authorization-server")
      return json(response, 200, {
        issuer: base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        registration_endpoint: `${base}/register`,
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
        grant_types_supported: ["authorization_code", "refresh_token"],
      });

    if (url.pathname === "/register")
      return json(response, 201, { ...decodeRegistration(body), client_id: "chef-client" });

    if (url.pathname === "/authorize") {
      const redirect = new URL(url.searchParams.get("redirect_uri") ?? "");
      const challenge = url.searchParams.get("code_challenge");

      assert.equal(redirect.hostname, "127.0.0.1");
      assert.ok(challenge);
      challenges.set(authorizationCode, challenge);
      redirect.searchParams.set("code", authorizationCode);
      redirect.searchParams.set("state", url.searchParams.get("state") ?? "");
      response.writeHead(302, { location: redirect.href });

      return response.end();
    }

    if (url.pathname === "/token") {
      const form = new URLSearchParams(body);
      const verifier = form.get("code_verifier") ?? "";
      const expected = challenges.get(form.get("code") ?? "");
      const redeemed =
        form.get("grant_type") === "refresh_token"
          ? form.get("refresh_token") === refreshToken
          : expected !== undefined &&
            createHash("sha256").update(verifier).digest("base64url") === expected;

      return redeemed
        ? json(response, 200, {
            access_token: accessToken,
            token_type: "Bearer",
            expires_in: 3600,
            refresh_token: refreshToken,
          })
        : json(response, 400, { error: "invalid_grant" });
    }

    if (url.pathname === "/mcp") {
      if (request.headers.authorization !== `Bearer ${accessToken}`)
        return json(
          response,
          401,
          {},
          {
            "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`,
          },
        );

      if (request.method !== "POST") {
        response.writeHead(405);

        return response.end();
      }

      const message = decodeJsonRpcRequest(body);

      if (message.id === undefined) {
        response.writeHead(202);

        return response.end();
      }

      const result = Match.value(message.method).pipe(
        Match.when("initialize", () => ({
          protocolVersion: message.params?.protocolVersion ?? null,
          capabilities: { tools: {} },
          serverInfo: { name: "remote-fixture", version: "1.0.0" },
        })),
        Match.when("tools/list", () => ({
          tools: [{ name: "whoami", inputSchema: { type: "object" } }],
        })),
        Match.when("tools/call", () => ({ content: [{ type: "text", text: "signed in" }] })),
        Match.orElse(() => ({})),
      );

      return json(response, 200, { jsonrpc: "2.0", id: message.id, result });
    }

    return json(response, 404, {});
  })();
});

authorizationServer.listen(0, "127.0.0.1");

await once(authorizationServer, "listening");

const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
  authorizationServer.address(),
);

base = `http://127.0.0.1:${port}`;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-mcp-oauth-")))),
    (directory) =>
      attempt(async () => {
        // SAFETY: provider keys or proxies in the developer's environment would reach real services; only the faux provider and the local fixture may answer here.
        for (const key of Object.keys(process.env))
          if (/^(ANTHROPIC_|CLAUDE_|PI_|AWS_|GOOGLE_|AZURE_)|API_KEY|TOKEN|PROXY/i.test(key))
            delete process.env[key];

        process.env.HOME = directory;

        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });
        const filename = path.join(directory, "chef.sqlite");
        const database = await openDatabase(filename);

        await runPromise(
          attempt(async () => {
            const secrets = new SecretStore({
              directory: dataDirectory,
              backend: "file",
              hasSealedSecrets: () => database.hasSealedSecrets(),
            });

            const servers = () =>
              new McpServers({ database, secrets, dataDirectory, changed: () => undefined });

            const mcp = servers();
            const remote = async (from: McpServers): Promise<McpServer | undefined> =>
              (await from.list()).find((server) => server.name === "remote");

            const settled = (pending: ReadonlyArray<McpServer["status"]["type"]>) => async () => {
              const server = await remote(mcp);

              return server && !pending.includes(server.status.type) ? server : undefined;
            };

            await mcp.create({
              name: "remote",
              description: "",
              transport: { type: "http", url: `${base}/mcp`, headers: [] },
              exposure: "direct",
              enabled: true,
            });

            const unsigned = await eventually(
              settled(["checking", "unchecked"]),
              "the first check of the OAuth server",
            );

            assert.deepEqual(unsigned.status, { type: "sign-in-required" });
            assert.equal(unsigned.signedIn, false);

            await mcp.signIn("remote");

            const authorizationUrl = await eventually(async () => {
              const server = await remote(mcp);

              return server?.status.type === "signing-in" && server.status.url !== null
                ? server.status.url
                : undefined;
            }, "Pi's authorization URL");

            assert.equal(
              `${new URL(authorizationUrl).origin}${new URL(authorizationUrl).pathname}`,
              `${base}/authorize`,
            );

            const browser = await fetch(authorizationUrl);

            assert.ok(browser.ok, `the sign-in callback answered ${browser.status}`);

            const signedIn = await eventually(
              settled(["signing-in", "checking", "unchecked", "sign-in-required"]),
              "the server to connect after signing in",
            );

            assert.deepEqual(signedIn.status, { type: "connected", tools: ["whoami"] });
            assert.equal(signedIn.signedIn, true);

            const rawStore = Buffer.concat(
              await Promise.all(
                (await readdir(directory))
                  .filter((name) => name.startsWith("chef.sqlite"))
                  .map((name) => readFile(path.join(directory, name))),
              ),
            );

            assert.ok(rawStore.length > 0);
            assert.ok(!rawStore.includes(accessToken), "the SQLite files hold the access token");
            assert.ok(!rawStore.includes(refreshToken), "the SQLite files hold the refresh token");
            await assert.rejects(access(path.join(dataDirectory, "pi", "agent", "mcp-auth.json")), {
              code: "ENOENT",
            });

            const restarted = servers();

            assert.equal((await remote(restarted))?.signedIn, true);

            const faux = fauxProvider({ provider: "faux", models: [{ id: "m1" }] });
            const declared: string[][] = [];

            faux.setResponses([
              (context) => {
                declared.push(declaredTools(context.messages));

                return fauxAssistantMessage("Signed in.");
              },
            ]);

            const pi = new PiRuntime({
              dataDirectory,
              database,
              secrets,
              nativeProviders: [faux.provider],
              mcp: restarted,
            }).account(randomUUID());

            const turn = await runPromise(
              Effect.scoped(
                Effect.gen(function* () {
                  const session = yield* openPiSession({
                    pi,
                    environment: process.env,
                    workspace: { cwd: directory },
                    options: { model: "faux/m1", effort: null },
                    resume: Option.none(),
                    mcp: { type: "enabled" },
                  });

                  const events: EngineEvent[] = [];

                  yield* session.startTurn({ prompt: "Who am I?" });

                  const exit = yield* session.events.pipe(
                    Stream.tap((event) => Effect.sync(() => events.push(event))),
                    Stream.runDrain,
                    Effect.exit,
                  );

                  return {
                    events,
                    failure: Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined,
                  };
                }),
              ),
            );

            assert.equal(turn.failure, undefined);
            assert.ok(
              declared.at(-1)?.includes("mcp__remote__whoami"),
              `the signed-in server's tools weren't declared: ${JSON.stringify(declared)}`,
            );

            await mcp.signOut("remote");

            assert.equal((await remote(mcp))?.signedIn, false);
            assert.equal((await remote(servers()))?.signedIn, false);

            const signedOut = await eventually(
              settled(["checking", "unchecked", "connected"]),
              "the check after signing out",
            );

            assert.deepEqual(signedOut.status, { type: "sign-in-required" });

            console.log(
              JSON.stringify({
                signedIn: signedIn.signedIn,
                status: signedIn.status.type,
                sessionTools: declared.at(-1)?.filter((tool) => tool.startsWith("mcp__")) ?? [],
                signedOut: signedOut.status.type,
              }),
            );
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
).finally(() => authorizationServer.close());
