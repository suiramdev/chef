import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { ThreadEvent } from "@chef/domain";
import { contentText, fauxToolCall, type FauxResponseStep } from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { PiExtensions } from "../../src/engines/pi/extensions";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  Threads,
  createPantry,
  isolate,
  piAccounts,
  reply,
  scriptedPi,
} from "../controlled-pi";

const bridge = `
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";

const said = (message) =>
  typeof message.content === "string"
    ? message.content
    : message.content.filter((part) => part.type === "text").map((part) => part.text).join("");

const finished = (model, stopReason, text, errorMessage) => ({
  role: "assistant",
  content: text ? [{ type: "text", text }] : [],
  api: model.api,
  provider: model.provider,
  model: model.id,
  usage: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  },
  stopReason,
  errorMessage,
  timestamp: Date.now(),
});

export default function (pi) {
  pi.registerProvider("bridge-kit", {
    name: "Bridge Kit",
    baseUrl: "bridge-kit",
    apiKey: "not-used",
    api: "bridge-kit",
    models: [
      {
        id: "kit-1",
        name: "Kit One",
        reasoning: false,
        input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 200000,
        maxTokens: 8000,
      },
    ],
    streamSimple(model, context) {
      const stream = createAssistantMessageEventStream();
      const prompt = said(context.messages.findLast((message) => message.role === "user"));

      queueMicrotask(() => {
        if (prompt.includes("sign in")) {
          const failed = finished(model, "error", "", "Claude Code needs you to sign in. Run claude, then /login.");

          stream.push({ type: "error", reason: "error", error: failed });
          return;
        }

        const asked = (prompt.split("User prompt:\\n")[1] ?? prompt).split("\\n")[0];
        const text = "Bridge heard: " + asked;
        const message = finished(model, "stop", text);

        stream.push({ type: "start", partial: finished(model, "stop", "") });
        stream.push({ type: "text_start", contentIndex: 0, partial: message });
        stream.push({ type: "text_delta", contentIndex: 0, delta: text, partial: message });
        stream.push({ type: "text_end", contentIndex: 0, content: text, partial: message });
        stream.push({ type: "done", reason: "stop", message });
      });

      return stream;
    },
  });
}
`;

const ask = `
module.exports = function (pi) {
  pi.registerTool({
    name: "AskKit",
    label: "Ask Kit",
    description: "Ask the kit a question.",
    parameters: {
      type: "object",
      properties: { question: { type: "string" } },
      required: ["question"],
    },
    async execute(_id, params) {
      return { content: [{ type: "text", text: "Kit says yes to " + params.question }], details: undefined };
    },
  });
};
`;

const manifest = (name: string, entry: string) =>
  JSON.stringify({ name, version: "0.1.0", pi: { extensions: [entry] } });

const assistantText = (events: readonly ThreadEvent[], missionId: string): string => {
  const replies = new Set(
    events.flatMap((event) =>
      event.type === "message-start" && event.role === "assistant" && event.missionId === missionId
        ? [event.messageId]
        : [],
    ),
  );

  return events
    .flatMap((event) =>
      event.type === "message-delta" && replies.has(event.messageId) ? [event.text] : [],
    )
    .join("");
};

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-providers-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        const bridgeKit = path.join(directory, "pi-bridge-kit");
        const askKit = path.join(directory, "pi-ask-kit");

        await mkdir(dataDirectory, { mode: 0o700 });
        await mkdir(bridgeKit);
        await mkdir(askKit);
        await writeFile(
          path.join(bridgeKit, "package.json"),
          manifest("pi-bridge-kit", "./bridge.ts"),
        );

        await writeFile(path.join(bridgeKit, "bridge.ts"), bridge);
        await writeFile(path.join(askKit, "package.json"), manifest("pi-ask-kit", "./ask.js"));
        await writeFile(path.join(askKit, "ask.js"), ask);

        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        await runPromise(
          attempt(async () => {
            const extensions = new PiExtensions({ dataDirectory, database });
            const projectId = await database.createProject("Pantry", [repository]);
            const pi = scriptedPi();
            const { accounts, agentAccountId } = await piAccounts(
              database,
              dataDirectory,
              pi,
              extensions,
            );

            const threads = new Threads(database, dataDirectory, accounts);
            const listed = async () =>
              (await accounts.models(agentAccountId, new AbortController().signal)).models.flatMap(
                (model) => (model.id.startsWith("bridge-kit/") ? [model] : []),
              );

            assert.deepEqual(await listed(), []);

            await extensions.install(bridgeKit);
            const installed = await extensions.install(askKit);

            assert.equal(installed.agentDirectory, path.join(dataDirectory, "pi", "agent"));

            assert.deepEqual(await listed(), [
              {
                id: "bridge-kit/kit-1",
                name: "Kit One",
                description: "bridge-kit",
                reasoning: false,
                effortLevels: [],
              },
            ]);

            const start = (model: string, prompt: string) =>
              threads.manager.start({
                type: "start-mission",
                projectId,
                agentAccountId,
                model,
                effort: null,
                approvalMode: "auto",
                mode: "checkout",
                prompt,
                context: { mentions: [], attachmentIds: [] },
              });

            const bridged = await start("bridge-kit/kit-1", "Plate the soup.");

            await threads.completed(bridged);
            assert.equal(
              assistantText(threads.events, bridged.id),
              "Bridge heard: Plate the soup.",
            );

            const refused = await start("bridge-kit/kit-1", "Please sign in first.");
            const ended = await threads.ended(refused.id);

            assert.equal(ended.status, "failed");
            assert.match(ended.message ?? "", /needs you to sign in/);

            let answer = "";
            const answered: FauxResponseStep = (context) => {
              const result = context.messages.findLast((message) => message.role === "toolResult");

              answer = result?.role === "toolResult" ? contentText(result.content) : "";

              return reply("The kit agreed.");
            };

            pi.script(
              act(fauxToolCall("AskKit", { question: "dessert?" }, { id: "ask" })),
              answered,
            );

            await threads.completed(await threads.start(projectId, agentAccountId, "auto", "Ask."));
            assert.equal(answer, "Kit says yes to dessert?");
            assert.equal(pi.unanswered(), 0);

            const entry = installed.extensions.find((extension) => extension.name === "bridge");

            assert.ok(entry, "The bridge kit lists its extension.");
            await extensions.setEnabled(entry.path, false);
            assert.deepEqual(await listed(), []);

            await extensions.setEnabled(entry.path, true);
            assert.equal((await listed()).length, 1);

            await extensions.remove(bridgeKit);
            assert.deepEqual(await listed(), []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Pi extension providers: listed, ran a turn, reported a failure, answered a tool, removed when off.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
