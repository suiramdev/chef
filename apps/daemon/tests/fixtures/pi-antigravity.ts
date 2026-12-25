import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { AgentAccountLogin, ThreadEvent } from "@chef/domain";
import { Effect, Schema } from "effect";

import { AgentAccountLogins } from "../../src/agents/account-logins";
import { LiveSessions } from "../../src/agents/live-sessions";
import { attempt, runPromise } from "../../src/shared/errors";
import { Threads, createPantry, isolate, piAccounts, scriptedPi } from "../controlled-pi";

const neon = "antigravity/gemini-4-neon";
const project = "pantry-project";

const Envelope = Schema.fromJsonString(
  Schema.Struct({
    project: Schema.optional(Schema.String),
    model: Schema.optional(Schema.String),
    request: Schema.optional(Schema.Json),
  }),
);

const decodeEnvelope = Schema.decodeUnknownSync(Envelope);

interface Received {
  readonly url: string;
  readonly authorization: string | null;
  readonly agent: string | null;
  readonly body: typeof Envelope.Type;
}

const frame = (parts: ReadonlyArray<object>) =>
  `data: ${JSON.stringify({
    response: {
      candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 8, totalTokenCount: 128 },
      responseId: "reply",
    },
  })}\r\n\r\n`;

function answer(body: typeof Envelope.Type): string {
  const sent = JSON.stringify(body.request);

  if (sent.includes('"functionResponse"')) return frame([{ text: "The label is written." }]);

  return frame([
    {
      functionCall: { name: "bash", args: { command: "echo labelled > label.txt" }, id: "label" },
      thoughtSignature: "c2lnbmF0dXJl",
    },
  ]);
}

const tokens = () =>
  Response.json({ access_token: "ya29.pantry", refresh_token: "1//pantry", expires_in: 3600 });

const headerOf = (init: RequestInit | undefined, name: string) =>
  new Headers(init?.headers).get(name);

function fakeGoogle() {
  const received: Received[] = [];
  let refusing = false;

  const serve: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);

    if (url === "https://oauth2.googleapis.com/token") return tokens();

    assert.ok(url.startsWith("https://daily-cloudcode-pa.googleapis.com/v1internal:"), url);

    const body = decodeEnvelope(String(init?.body));

    received.push({
      url,
      authorization: headerOf(init, "authorization"),
      agent: headerOf(init, "user-agent"),
      body,
    });

    if (refusing) return Response.json({ error: { code: 401 } }, { status: 401 });
    if (url.endsWith("loadCodeAssist"))
      return Response.json({ cloudaicompanionProject: { id: project } });

    return new Response(answer(body), { headers: { "content-type": "text/event-stream" } });
  };

  return {
    received,
    serve,
    refuseSignIn: () => {
      refusing = true;
    },
  };
}

const said = (threads: Threads, missionId: string): string =>
  threads.events
    .flatMap((event) =>
      event.type === "message-delta" && event.missionId === missionId ? [event.text] : [],
    )
    .join("");

type Approval = Extract<ThreadEvent, { type: "approval-requested" }>;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-agy-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");

        await mkdir(dataDirectory, { mode: 0o700 });

        const google = fakeGoogle();

        globalThis.fetch = google.serve;

        const filename = path.join(directory, "chef.sqlite");
        const database = await openDatabase(filename);

        await runPromise(
          attempt(async () => {
            const { accounts, agentAccountId } = await piAccounts(
              database,
              dataDirectory,
              scriptedPi(),
            );

            const { providers } = await accounts.providers(agentAccountId);

            assert.ok(
              providers.some(({ id, apiKey }) => id === "google" && apiKey),
              "Antigravity replaced Pi's own Google provider",
            );

            assert.equal(providers.find(({ id }) => id === "antigravity")?.configured, false);

            const settled = Promise.withResolvers<AgentAccountLogin>();
            const logins = new AgentAccountLogins(accounts, (login) => {
              const prompt = login.provider?.prompt;

              if (prompt && login.url) {
                const state = new URL(login.url).searchParams.get("state") ?? "";

                assert.match(login.provider?.instructions ?? "", /may suspend/);
                logins.answer(
                  agentAccountId,
                  prompt.id,
                  `http://localhost:51121/oauth-callback?state=${state}&code=4%2Fcode`,
                );
              }

              if (login.status !== "waiting") settled.resolve(login);
            });

            await logins.start(agentAccountId, { providerId: "antigravity", method: "oauth" });

            const login = await settled.promise;

            assert.equal(login.status, "completed", login.message ?? "");

            const account = await accounts.piAccount(agentAccountId);
            const models = (await account.availableModels()).filter(
              ({ provider }) => provider === "antigravity",
            );

            assert.ok(models.some(({ name }) => name === "Gemini 4 Neon"));

            const projectId = await database.createProject("Pantry", [repository]);
            const kept = new LiveSessions();
            const threads = new Threads(database, dataDirectory, accounts, { sessions: kept });

            const start = (prompt: string) =>
              threads.manager.start({
                type: "start-mission",
                projectId,
                agentAccountId,
                model: neon,
                effort: "high",
                approvalMode: "ask",
                mode: "checkout",
                prompt,
                context: { mentions: [], attachmentIds: [] },
              });

            const mission = await start("Label the shelf");
            const approval = await threads.next(
              (event): event is Approval => event.type === "approval-requested",
            );

            assert.equal(approval.toolName, "Bash");
            await threads.manager.respond(mission.id, approval.approvalId, "allow");
            await threads.completed(mission);

            assert.equal(
              await readFile(path.join(repository.repositoryPath, "label.txt"), "utf8"),
              "labelled\n",
            );

            assert.match(said(threads, mission.id), /The label is written\./);

            const [turn] = google.received.filter(({ url }) => url.includes("streamGenerate"));

            assert.equal(turn?.authorization, "Bearer ya29.pantry");
            assert.deepEqual([turn.body.project, turn.body.model], [project, "gemini-4-neon-high"]);
            assert.match(turn.agent ?? "", /^antigravity\/cli\//);
            assert.match(JSON.stringify(turn.body.request), /"name":"send_message"/);
            assert.doesNotMatch(
              JSON.stringify(turn.body.request),
              /additionalProperties|parametersJsonSchema/,
            );

            const stored = Buffer.concat(
              await Promise.all(
                [filename, `${filename}-wal`].map((file) =>
                  readFile(file).catch(() => Buffer.alloc(0)),
                ),
              ),
            );

            assert.ok(!stored.includes("1//pantry"), "the refresh token is stored in the clear");
            await kept.close();
            google.refuseSignIn();

            const refused = await start("Hello again");
            const status = await threads.ended(refused.id);

            assert.equal(status.status, "failed");
            assert.match(status.message ?? "", /Sign in to Antigravity again/);
            await kept.close();
            await logins.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write("Antigravity: signed in, ran Chef's tools, reported 401.\n");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
