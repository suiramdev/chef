/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect, Exit, Option, Schema, Stream } from "effect";

import type { EngineEvent } from "../src/engines/Engine";
import { PiRuntime, type PiCredentialDatabase } from "../src/engines/pi/PiRuntime";
import { openPiSession, type PiSession } from "../src/engines/pi/PiSession";
import { attempt, runPromise } from "../src/errors";
import { SecretStore } from "../src/secrets";

const noCredentials: PiCredentialDatabase = {
  piCredential: async () => null,
  piCredentialTypes: async () => [],
  savePiCredential: async () => false,
  deletePiCredential: async () => undefined,
};

const ResponsesRequest = Schema.Struct({
  reasoning: Schema.optional(Schema.Struct({ effort: Schema.optional(Schema.String) })),
  input: Schema.Array(Schema.Unknown),
  tools: Schema.optional(Schema.Array(Schema.Struct({ name: Schema.optional(Schema.String) }))),
});

const toolNames = (request: ResponsesRequest | undefined) =>
  (request?.tools ?? []).flatMap((tool) => (tool.name ? [tool.name] : []));

type ResponsesRequest = typeof ResponsesRequest.Type;

const decodeResponsesRequest = Schema.decodeUnknownSync(ResponsesRequest);

const decodeConfigurationUpdate = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("configuration_update"),
    reasoning: Schema.Struct({ effort: Schema.String }),
  }),
);

const sse = (events: readonly object[]) =>
  new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });

const usage = { input_tokens: 10, output_tokens: 5, total_tokens: 15 };

const toolCallReply = (id: string, name: string, args: Readonly<Record<string, string>>) => {
  const item = {
    type: "function_call",
    id: "fc_1",
    call_id: "call_1",
    name,
    arguments: JSON.stringify(args),
  };

  return sse([
    { type: "response.created", response: { id } },
    { type: "response.output_item.added", output_index: 0, item: { ...item, arguments: "" } },
    { type: "response.output_item.done", output_index: 0, item: { ...item, status: "completed" } },
    { type: "response.completed", response: { id, status: "completed", usage } },
  ]);
};

const textReply = (id: string) => {
  const item = { type: "message", id: "msg_1", role: "assistant" };

  return sse([
    { type: "response.created", response: { id } },
    { type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } },
    { type: "response.output_text.delta", output_index: 0, content_index: 0, delta: "Done." },
    {
      type: "response.output_item.done",
      output_index: 0,
      item: {
        ...item,
        status: "completed",
        content: [{ type: "output_text", text: "Done.", annotations: [] }],
      },
    },
    { type: "response.completed", response: { id, status: "completed", usage } },
  ]);
};

const configurationUpdates = (request: ResponsesRequest | undefined) =>
  (request?.input ?? []).flatMap((item) =>
    Option.match(decodeConfigurationUpdate(item), {
      onNone: () => [],
      onSome: (update) => [update.reasoning.effort],
    }),
  );

interface Wire {
  readonly requests: ResponsesRequest[];
  readonly firstRequestArrived: Promise<void>;
  readonly releaseFirstReply: () => void;
  readonly runtime: PiRuntime;
  readonly cwd: string;
}

const levels = { low: "low", medium: "medium", high: "high" };

const unknownToolCall = () => toolCallReply("resp_1", "missing_tool", {});

async function openWire(
  directory: string,
  firstReply: () => Response,
): Promise<Wire & { readonly close: () => Promise<void> }> {
  const requests: ResponsesRequest[] = [];
  const held = Promise.withResolvers<void>();
  const firstRequestArrived = Promise.withResolvers<void>();

  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      const body = decodeResponsesRequest(await request.json());

      requests.push(body);

      if (requests.length === 1) {
        firstRequestArrived.resolve();
        await held.promise;

        return firstReply();
      }

      return textReply(`resp_${requests.length}`);
    },
  });

  const cwd = path.join(directory, "workspace");
  const dataDirectory = path.join(directory, "data");

  await mkdir(cwd);
  await mkdir(dataDirectory, { mode: 0o700 });

  const runtime = new PiRuntime({
    dataDirectory,
    database: noCredentials,
    secrets: new SecretStore({
      directory: dataDirectory,
      backend: "file",
      hasSealedSecrets: async () => false,
    }),
  });

  await mkdir(runtime.paths.root, { recursive: true, mode: 0o700 });
  await writeFile(
    runtime.paths.modelsPath,
    JSON.stringify({
      providers: {
        wire: {
          baseUrl: `http://127.0.0.1:${server.port}/v1`,
          api: "openai-responses",
          apiKey: "sk-test",
          models: [
            {
              id: "luna",
              reasoning: true,
              thinkingLevelMap: levels,
              compat: { supportsMidConvoEffort: true },
            },
            { id: "plain", reasoning: true, thinkingLevelMap: levels },
          ],
        },
      },
    }),
  );

  return {
    requests,
    firstRequestArrived: firstRequestArrived.promise,
    releaseFirstReply: held.resolve,
    runtime,
    cwd,
    close: async () => {
      held.resolve();
      await server.stop(true);
    },
  };
}

const withWire = (use: (wire: Wire) => Promise<void>, firstReply = unknownToolCall) =>
  runPromise(
    Effect.acquireUseRelease(
      attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-mid-turn-effort-")))),
      (directory) =>
        Effect.acquireUseRelease(
          attempt(() => openWire(directory, firstReply)),
          (wire) => attempt(() => use(wire)),
          (wire) => attempt(() => wire.close()).pipe(Effect.orDie),
        ),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );

const refusedByTest = { text: "Not used in this test.", isError: true };

const changeEffortWhileFirstRequestHeld = (
  runtime: PiRuntime,
  cwd: string,
  model: string,
  firstRequestArrived: Promise<void>,
  releaseFirstReply: () => void,
) =>
  runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const session = yield* openPiSession({
          pi: runtime.account("5b0d3c1e-8f7a-4e2b-9c6d-1a2b3c4d5e6f"),
          environment: process.env,
          workspace: { cwd },
          options: { model, effort: "low" },
          resume: Option.none(),
          effortControl: {
            levels: ["low", "high"],
            startsAt: "low",
            set: async () => refusedByTest,
          },
        });

        const keepsPromptCache = yield* session.turnEffort.keepsPromptCache;
        const appliedBeforeTurn = yield* session.turnEffort.applyToRunningTurn("high");

        yield* session.startTurn({ prompt: "Fix the flaky test." });
        yield* Effect.promise(() => firstRequestArrived);

        const applied = yield* session.turnEffort.applyToRunningTurn("high");

        releaseFirstReply();

        const events: EngineEvent[] = [];
        const exit = yield* session.events.pipe(
          Stream.runForEach((event) => Effect.sync(() => events.push(event))),
          Effect.exit,
        );

        return {
          keepsPromptCache,
          appliedBeforeTurn,
          applied,
          completed: Exit.isSuccess(exit),
          events,
        };
      }),
    ),
  );

describe("mid-turn effort", () => {
  test("a model with supportsMidConvoEffort takes the change in the running turn as a configuration_update item, keeping reasoning.effort and its cache", () =>
    withWire(async ({ requests, firstRequestArrived, releaseFirstReply, runtime, cwd }) => {
      const result = await changeEffortWhileFirstRequestHeld(
        runtime,
        cwd,
        "wire/luna",
        firstRequestArrived,
        releaseFirstReply,
      );

      expect(result).toMatchObject({
        keepsPromptCache: true,
        appliedBeforeTurn: false,
        applied: true,
        completed: true,
      });

      expect(result.events.filter((event) => event.type === "turn.started")).toHaveLength(1);
      expect(requests).toHaveLength(2);
      expect(toolNames(requests[0])).toContain("set_effort");

      expect(requests.map((request) => request.reasoning?.effort)).toEqual(["medium", "medium"]);
      expect(configurationUpdates(requests[0])).toEqual(["low"]);
      expect(configurationUpdates(requests[1])).toEqual(["low", "high"]);
      expect(requests[1]?.input.slice(0, requests[0]?.input.length)).toEqual(requests[0]!.input);
      expect(requests[1]?.input.at(-1)).toEqual({
        type: "configuration_update",
        reasoning: { effort: "high" },
      });
    }));

  test("a model without it leaves the running turn untouched and finishes without an error", () =>
    withWire(async ({ requests, firstRequestArrived, releaseFirstReply, runtime, cwd }) => {
      const result = await changeEffortWhileFirstRequestHeld(
        runtime,
        cwd,
        "wire/plain",
        firstRequestArrived,
        releaseFirstReply,
      );

      expect(result).toMatchObject({
        keepsPromptCache: false,
        appliedBeforeTurn: false,
        applied: false,
        completed: true,
      });

      expect(requests).toHaveLength(2);
      expect(toolNames(requests[0])).not.toContain("set_effort");
      expect(requests.map((request) => request.reasoning?.effort)).toEqual(["low", "low"]);
      expect(requests.flatMap(configurationUpdates)).toEqual([]);
    }));

  test("the agent's set_effort call changes the effort of its own running turn", () =>
    withWire(
      async ({ requests, releaseFirstReply, runtime, cwd }) => {
        const asked: Array<{ level: string; reason: string }> = [];
        let open: PiSession | undefined;

        const completed = await runPromise(
          Effect.scoped(
            Effect.gen(function* () {
              const session = yield* openPiSession({
                pi: runtime.account("5b0d3c1e-8f7a-4e2b-9c6d-1a2b3c4d5e6f"),
                environment: process.env,
                workspace: { cwd },
                options: { model: "wire/luna", effort: "low" },
                resume: Option.none(),
                effortControl: {
                  levels: ["low", "medium", "high"],
                  startsAt: "low",
                  set: async (level, reason) => {
                    asked.push({ level, reason });

                    const applied = await runPromise(open!.turnEffort.applyToRunningTurn(level));

                    return {
                      text: applied ? `Effort is now ${level}.` : "Refused.",
                      isError: !applied,
                    };
                  },
                },
              });

              open = session;
              releaseFirstReply();
              yield* session.startTurn({ prompt: "Fix the flaky test." });

              return Exit.isSuccess(yield* Effect.exit(Stream.runDrain(session.events)));
            }),
          ),
        );

        expect(completed).toBe(true);
        expect(asked).toEqual([{ level: "high", reason: "The race needs a deeper look." }]);
        expect(requests).toHaveLength(2);
        expect(configurationUpdates(requests[0])).toEqual(["low"]);
        expect(configurationUpdates(requests[1])).toEqual(["low", "high"]);
        expect(requests.map((request) => request.reasoning?.effort)).toEqual(["medium", "medium"]);
      },
      () =>
        toolCallReply("resp_1", "set_effort", {
          effort: "high",
          reason: "The race needs a deeper look.",
        }),
    ));
});
