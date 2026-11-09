/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect, Exit, Option, Stream } from "effect";

import type { EngineEvent } from "../src/engines/Engine";
import { PiRuntime, type PiCredentialDatabase } from "../src/engines/pi/PiRuntime";
import { openPiSession } from "../src/engines/pi/PiSession";
import { attempt, runPromise } from "../src/errors";
import { SecretStore } from "../src/secrets";

// SAFETY: the wire provider authenticates with a literal models.json key, so sessions never read or write this store.
const noCredentials: PiCredentialDatabase = {
  piCredential: async () => null,
  piCredentialTypes: async () => [],
  savePiCredential: async () => false,
  deletePiCredential: async () => undefined,
};

interface ResponsesRequest {
  readonly reasoning?: { readonly effort?: string };
  readonly input: ReadonlyArray<{
    readonly type?: string;
    readonly reasoning?: { effort: string };
  }>;
}

const sse = (events: readonly object[]) =>
  new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });

const usage = { input_tokens: 10, output_tokens: 5, total_tokens: 15 };

// SAFETY: one reply calls a tool the session doesn't have, so Pi answers it with a tool error and asks the model again in the same turn; the next reply ends the turn.
const toolCallReply = (id: string) => {
  const item = {
    type: "function_call",
    id: "fc_1",
    call_id: "call_1",
    name: "nope",
    arguments: "{}",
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
    item.type === "configuration_update" && item.reasoning ? [item.reasoning.effort] : [],
  );

interface Wire {
  readonly requests: ResponsesRequest[];
  readonly pending: Promise<void>;
  readonly release: () => void;
  readonly runtime: PiRuntime;
  readonly cwd: string;
}

const levels = { low: "low", medium: "medium", high: "high" };

// SAFETY: a local Responses endpoint that records every request body and holds the turn's first reply until the test has changed effort, so the change provably lands while that turn is streaming.
async function openWire(
  directory: string,
): Promise<Wire & { readonly close: () => Promise<void> }> {
  const requests: ResponsesRequest[] = [];
  const held = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<void>();

  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      // SAFETY: Pi's openai-responses transport posts a Responses create body; the test reads only reasoning and input from it.
      const body = (await request.json()) as ResponsesRequest;

      requests.push(body);

      if (requests.length === 1) {
        pending.resolve();
        await held.promise;

        return toolCallReply("resp_1");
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
    pending: pending.promise,
    release: held.resolve,
    runtime,
    cwd,
    close: async () => {
      held.resolve();
      await server.stop(true);
    },
  };
}

const withWire = (use: (wire: Wire) => Promise<void>) =>
  runPromise(
    Effect.acquireUseRelease(
      attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-mid-turn-effort-")))),
      (directory) =>
        Effect.acquireUseRelease(
          attempt(() => openWire(directory)),
          (wire) => attempt(() => use(wire)),
          (wire) => attempt(() => wire.close()).pipe(Effect.orDie),
        ),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );

// SAFETY: starts a turn, changes its effort once the turn's first model request is in flight and unanswered, then lets the turn finish and reports what the change returned and how the turn ended.
const midTurnChange = (
  runtime: PiRuntime,
  cwd: string,
  model: string,
  pending: Promise<void>,
  release: () => void,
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
        });

        const supported = yield* session.turnEffort.supported;

        yield* session.startTurn({ prompt: "Fix the flaky test." });
        yield* Effect.promise(() => pending);

        const applied = yield* session.turnEffort.apply("high");

        release();

        const events: EngineEvent[] = [];
        const exit = yield* session.events.pipe(
          Stream.runForEach((event) => Effect.sync(() => events.push(event))),
          Effect.exit,
        );

        return { supported, applied, completed: Exit.isSuccess(exit), events };
      }),
    ),
  );

describe("mid-turn effort", () => {
  test("a model with supportsMidConvoEffort takes the change in the running turn as a configuration_update item, keeping reasoning.effort and its cache", () =>
    withWire(async ({ requests, pending, release, runtime, cwd }) => {
      const result = await midTurnChange(runtime, cwd, "wire/luna", pending, release);

      expect(result).toMatchObject({ supported: true, applied: true, completed: true });
      expect(result.events.filter((event) => event.type === "turn.started")).toHaveLength(1);
      expect(requests).toHaveLength(2);

      // SAFETY: one turn, two model requests; the request-level effort never moves, so the cached prefix survives, and the turn's second request ends with the new level.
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
    withWire(async ({ requests, pending, release, runtime, cwd }) => {
      const result = await midTurnChange(runtime, cwd, "wire/plain", pending, release);

      expect(result).toMatchObject({ supported: false, applied: false, completed: true });
      expect(requests).toHaveLength(2);
      expect(requests.map((request) => request.reasoning?.effort)).toEqual(["low", "low"]);
      expect(requests.flatMap(configurationUpdates)).toEqual([]);
    }));
});
