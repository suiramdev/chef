import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import type { ConversationEvent } from "@chef/domain";
import { Effect } from "effect";

import type { Coalescing } from "../../src/conversations/EventProjector";
import { attempt, runPromise } from "../../src/errors";
import {
  Conversations,
  createPantry,
  isolate,
  piAccounts,
  reply,
  scriptedPi,
  type ScriptedPi,
} from "../controlled-pi";

// SAFETY: the faux provider streams four characters per token at token size 1, so each of these 200 tokens arrives as its own delta.
const tokens = Array.from({ length: 200 }, (_, index) => `${String(index).padStart(3, "0")} `);

async function streamReply(
  database: Database,
  dataDirectory: string,
  projectId: string,
  pi: ScriptedPi,
  coalescing: Coalescing | undefined,
) {
  const appended: ConversationEvent[] = [];
  const counted: Database = {
    ...database,
    appendConversationEvent: async (input) => {
      const event = await database.appendConversationEvent(input);

      appended.push(event);

      return event;
    },
  };

  const { accounts, agentAccountId } = await piAccounts(counted, dataDirectory, pi);
  const conversations = new Conversations(counted, dataDirectory, accounts, { coalescing });

  pi.script(reply(tokens.join("")));

  const thread = await conversations.start(projectId, agentAccountId, "ask", "Count to 200.");

  await conversations.completed(thread);
  await conversations.manager.close();

  const events: ConversationEvent[] = [];

  for (let cursor = 0; ;) {
    const replay = await database.conversationReplay(thread.id, cursor);

    events.push(...replay.events);

    if (replay.cursor >= replay.watermark || replay.events.length === 0) break;
    cursor = replay.cursor;
  }

  const assistant = events.find(
    (event) => event.type === "message-start" && event.role === "assistant",
  );

  assert.ok(assistant?.type === "message-start");
  assert.ok(events.some((event) => event.type === "run-status" && event.status === "completed"));

  const deltas = events.flatMap((event) =>
    event.type === "message-delta" && event.messageId === assistant.messageId ? [event.text] : [],
  );

  return {
    text: deltas.join(""),
    deltaRows: deltas.length,
    appends: appended.filter((event) => event.runId === assistant.runId).length,
  };
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-delta-coalescing-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });

        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        const measured = await runPromise(
          attempt(async () => {
            const projectId = await database.createProject("Pantry", [repository]);
            const pi = scriptedPi(1);

            return {
              tokens: tokens.join(""),
              perDelta: await streamReply(database, dataDirectory, projectId, pi, {
                window: "50 millis",
                size: 1,
              }),
              coalesced: await streamReply(database, dataDirectory, projectId, pi, undefined),
            };
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(JSON.stringify(measured));
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
