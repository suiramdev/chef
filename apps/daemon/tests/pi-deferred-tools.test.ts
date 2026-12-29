/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect, Option, Schema, Stream } from "effect";

import { PiRuntime } from "../src/engines/pi/runtime";
import { openPiSession } from "../src/engines/pi/session";
import { attempt, runPromise } from "../src/shared/errors";
import { SecretStore } from "../src/shared/secrets";
import { noProviderAccounts } from "./no-provider-accounts";

const decodeRequest = Schema.decodeUnknownSync(
  Schema.Struct({
    instructions: Schema.optional(Schema.Unknown),
    tools: Schema.optional(Schema.Unknown),
    input: Schema.Array(Schema.Unknown),
  }),
);

type WireRequest = ReturnType<typeof decodeRequest>;

const loadCreateAgent = {
  type: "function_call",
  id: "fc_1",
  call_id: "call_1",
  name: "load_chef_tools",
  arguments: JSON.stringify({ names: ["create_agent"] }),
  status: "completed",
};

const done = {
  type: "message",
  id: "msg_1",
  role: "assistant",
  status: "completed",
  content: [{ type: "output_text", text: "Done.", annotations: [] }],
};

const replyWith = (id: string, item: typeof loadCreateAgent | typeof done) =>
  new Response(
    [
      { type: "response.created", response: { id } },
      { type: "response.output_item.added", output_index: 0, item },
      { type: "response.output_item.done", output_index: 0, item },
      {
        type: "response.completed",
        response: {
          id,
          status: "completed",
          usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
        },
      },
    ]
      .map((event) => `data: ${JSON.stringify(event)}\n\n`)
      .join(""),
    { headers: { "content-type": "text/event-stream" } },
  );

const unused = async () => ({ text: "Not used in this test.", isError: true });

const requestsAcrossALoad = (directory: string, requests: WireRequest[]) =>
  Effect.gen(function* () {
    const server = yield* Effect.acquireRelease(
      Effect.sync(() =>
        Bun.serve({
          port: 0,
          hostname: "127.0.0.1",
          fetch: async (request) => {
            requests.push(decodeRequest(await request.json()));

            return replyWith(
              `resp_${requests.length}`,
              requests.length === 1 ? loadCreateAgent : done,
            );
          },
        }),
      ),
      (running) => attempt(() => running.stop(true)).pipe(Effect.orDie),
    );

    const cwd = path.join(directory, "workspace");
    const dataDirectory = path.join(directory, "data");

    const runtime = new PiRuntime({
      dataDirectory,
      database: noProviderAccounts,
      secrets: new SecretStore({
        directory: dataDirectory,
        backend: "file",
        hasSealedSecrets: async () => false,
      }),
    });

    yield* attempt(async () => {
      await mkdir(cwd);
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
                  compat: { supportsMidConvoSystemMessages: true, supportsAdditionalTools: true },
                },
              ],
            },
          },
        }),
      );
    });

    const session = yield* openPiSession({
      pi: runtime.account("5b0d3c1e-8f7a-4e2b-9c6d-1a2b3c4d5e6f"),
      environment: process.env,
      workspace: { cwd },
      options: { model: "wire/luna", effort: null },
      resume: Option.none(),
      agentManager: { list: unused, create: unused, update: unused, remove: unused },
    });

    yield* session.startTurn({ prompt: "Add a sommelier." });
    yield* Stream.runDrain(session.events);
  });

test("loading a management tool only appends to the request, so the provider's cached prefix still matches", () =>
  runPromise(
    Effect.acquireUseRelease(
      attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-deferred-tools-")))),
      (directory) =>
        Effect.gen(function* () {
          const requests: WireRequest[] = [];

          yield* Effect.scoped(requestsAcrossALoad(directory, requests));

          const [before, after] = requests;

          expect(requests).toHaveLength(2);
          expect(after?.tools).toEqual(before?.tools);
          expect(after?.instructions).toEqual(before?.instructions);
          expect(after?.input.slice(0, before?.input.length)).toEqual(before!.input);

          expect(JSON.stringify(before)).not.toContain('"name":"create_agent"');
          expect(JSON.stringify(after?.input.slice(before?.input.length))).toContain(
            '"name":"create_agent"',
          );
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  ));
