import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import { isThreadUnread, type ThreadEvent } from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { Bots } from "../../src/agents/bots";
import { attempt, runPromise } from "../../src/shared/errors";
import { agentChatDirectory } from "../../src/threads/agent-chat-run";
import {
  act,
  bash,
  held,
  isolate,
  agentAccounts,
  reply,
  scriptedAgent,
  terminal,
  Threads,
  type RunStatus,
} from "../controlled-agent";
import type { ModelStep } from "../fake-agent/model";
import { starterAgents } from "./starter-agents";

const observed =
  (seen: string[], text: string): ModelStep =>
  (context) => {
    seen.push(JSON.stringify(context));

    return reply(text);
  };

async function daemon(database: Database, dataDirectory: string) {
  const agent = scriptedAgent();
  const { accounts } = await agentAccounts(database, dataDirectory, agent);

  return { agent, threads: new Threads(database, dataDirectory, accounts) };
}

const message = (botId: string, prompt: string) => ({
  type: "send-agent-message" as const,
  botId,
  prompt,
  context: { mentions: [], attachmentIds: [] },
});

async function ended(threads: Threads, threadId: string, after: number): Promise<RunStatus> {
  const status = await threads.next(
    (event): event is RunStatus =>
      event.type === "run-status" &&
      terminal.has(event.status) &&
      threads.threadOf.get(event.runId) === threadId &&
      threads.events.indexOf(event) >= after,
  );

  return status;
}

const replies = (events: ReadonlyArray<ThreadEvent>) => {
  const assistant = new Set(
    events.flatMap((event) =>
      event.type === "message-start" && event.role === "assistant" ? [event.messageId] : [],
    ),
  );

  return events.flatMap((event) =>
    event.type === "message-delta" && assistant.has(event.messageId) ? [event.text] : [],
  );
};

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-agent-chats-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const dataDirectory = path.join(directory, "data");
        const filename = path.join(directory, "chef.sqlite");
        await mkdir(dataDirectory, { mode: 0o700 });

        let database = await openDatabase(filename);
        await new Bots(database).seed(starterAgents());
        await database.createProject("Pantry", []);

        const { bots } = await database.snapshot();
        const dev = bots.find((bot) => bot.name === "Dev");
        const reviewer = bots.find((bot) => bot.name === "Reviewer");

        assert.ok(dev && reviewer, "Dev and Reviewer are starter agents");
        assert.equal(await database.agentChat(dev.id), null, "no chat before the first message");

        let { agent, threads } = await daemon(database, dataDirectory);
        const seen: string[] = [];

        agent.script(observed(seen, "Hi, Dev here."));

        const first = await threads.manager.sendToAgent(message(dev.id, "Hello Dev"));

        assert.equal(first.delivery, "started");
        assert.equal(await database.agentChat(dev.id), first.threadId);
        assert.equal((await ended(threads, first.threadId, 0)).status, "completed");

        const chatFolder = await realpath(agentChatDirectory(dataDirectory, dev.id));

        assert.deepEqual(
          (await database.snapshot()).threads
            .filter((thread) => thread.id === first.threadId)
            .map((thread) => [thread.missionId, thread.botId]),
          [[null, dev.id]],
          "the chat is a thread of the agent, outside any Mission",
        );

        assert.equal(
          (await database.threadSession(first.threadId))?.cwd,
          chatFolder,
          "the run works in the chat's own folder",
        );

        const instructions = seen[0] ?? "";

        assert.match(instructions, /You are Dev, Software developer/);
        assert.match(instructions, /This is your own chat in Chef/);
        assert.match(instructions, /Reviewer \(Code reviewer\)/);
        assert.match(instructions, /Keep changes small, and verify them/);
        assert.match(instructions, /don't change them from this chat/);

        const answer = threads.events.find(
          (event) => event.type === "message-start" && event.role === "assistant",
        );

        assert.ok(answer?.type === "message-start");
        assert.deepEqual(answer.author, { type: "bot", botId: dev.id, name: "Dev" });
        assert.equal(answer.missionId, null);
        assert.deepEqual(threads.failures, []);

        await threads.manager.close();
        await database.close();

        database = await openDatabase(filename);
        await database.interruptThreadRuns();
        ({ agent, threads } = await daemon(database, dataDirectory));

        agent.script(observed(seen, "Still here."));

        const resumed = await threads.manager.sendToAgent(message(dev.id, "Are you still there?"));

        assert.equal(resumed.threadId, first.threadId, "the agent keeps one chat");
        assert.equal((await ended(threads, first.threadId, 0)).status, "completed");

        const after = seen[1] ?? "";

        assert.ok(after.includes("Hello Dev"), "the next message resumes the saved session");
        assert.ok(after.includes("Hi, Dev here."));
        assert.doesNotMatch(after, /The chat so far/);

        const history = await threads.manager.agentChat(dev.id);

        assert.equal(history.threadId, first.threadId);
        assert.deepEqual(replies(history.events), ["Hi, Dev here.", "Still here."]);
        assert.equal(history.more, false);

        const lastRunStart = history.events.find(
          (event) => event.runId === history.events.at(-1)?.runId,
        )?.sequence;

        assert.ok(lastRunStart);
        const older = await threads.manager.agentChat(dev.id, lastRunStart);

        assert.deepEqual(replies(older.events), ["Hi, Dev here."], "older messages page in");
        assert.ok(older.events.every((event) => event.sequence < lastRunStart));

        await database.setThreadSettings({ approvalMode: "ask" });
        agent.script(act(bash("chat-setting", "ls")), reply("Listed under the setting."));

        const following = threads.events.length;

        await threads.manager.sendToAgent(message(dev.id, "List your folder first"));
        const followed = await threads.approval("chat-setting");

        await threads.manager.respond(
          await threads.manager.target(null, first.threadId),
          followed.approvalId,
          "allow",
        );

        assert.equal((await ended(threads, first.threadId, following)).status, "completed");

        await database.setThreadSettings({ approvalMode: "auto" });
        await new Bots(database).update(dev.id, { approvalMode: "ask" });
        agent.script(act(bash("chat-lists", "ls")), reply("Listed."));

        const listing = threads.events.length;

        await threads.manager.sendToAgent(message(dev.id, "List your folder"));
        const asked = await threads.approval("chat-lists");

        assert.equal(asked.missionId, null);
        await threads.manager.respond(
          await threads.manager.target(null, first.threadId),
          asked.approvalId,
          "allow",
        );

        assert.equal((await ended(threads, first.threadId, listing)).status, "completed");

        const hold = held();
        const stopping = threads.events.length;

        agent.script(hold.step);
        await threads.manager.sendToAgent(message(dev.id, "Think for a long time"));
        await hold.reached;

        const [working] = threads.manager.chatActivity();

        assert.ok(working?.startedAt, "a working chat says when it started");
        assert.deepEqual(
          threads.manager.chatActivity(),
          [
            {
              botId: dev.id,
              threadId: first.threadId,
              status: "running",
              startedAt: working.startedAt,
            },
          ],
          "a working chat shows in the chat activity, by its agent",
        );

        assert.deepEqual(threads.manager.activity(), [], "a chat is not a Mission's activity");
        await threads.manager.cancel(first.threadId);
        assert.equal((await ended(threads, first.threadId, stopping)).status, "cancelled");
        assert.deepEqual(threads.manager.chatActivity(), [], "a stopped chat is no longer working");

        const { projects } = await database.snapshot();
        const pantry = projects.find((project) => project.name === "Pantry");

        assert.ok(pantry);
        agent.script(observed(seen, "On it."));

        const mentioning = threads.events.length;
        const mentioned = "Ask @Reviewer about @Pantry";

        await threads.manager.sendToAgent({
          ...message(dev.id, mentioned),
          context: {
            mentions: [
              { start: 4, end: 13, target: { type: "bot", botId: reviewer.id } },
              { start: 20, end: 27, target: { type: "project", projectId: pantry.id } },
            ],
            attachmentIds: [],
          },
        });

        assert.equal((await ended(threads, first.threadId, mentioning)).status, "completed");
        assert.match(seen.at(-1) ?? "", /means the Chef agent Reviewer \(Code reviewer\)/);
        assert.match(seen.at(-1) ?? "", /means the Chef Project \\+"Pantry\\+" \(id /);

        await assert.rejects(
          threads.manager.sendToAgent({
            ...message(dev.id, "@Gone"),
            context: {
              mentions: [
                { start: 0, end: 5, target: { type: "project", projectId: crypto.randomUUID() } },
              ],
              attachmentIds: [],
            },
          }),
          /A mentioned Project no longer exists/,
        );

        agent.script(reply("Reviewer here."));
        const reviewed = await threads.manager.sendToAgent(message(reviewer.id, "Hello Reviewer"));

        assert.notEqual(reviewed.threadId, first.threadId, "each agent has a chat of its own");
        assert.equal((await ended(threads, reviewed.threadId, 0)).status, "completed");

        const chatUnread = async () => {
          const chat = (await database.snapshot()).threads.find(
            (thread) => thread.id === reviewed.threadId,
          );

          assert.ok(chat);

          return isThreadUnread(chat);
        };

        assert.ok(await chatUnread(), "a finished reply leaves the chat unread");
        assert.equal(
          await database.setThreadRead(await threads.manager.target(null, reviewed.threadId), true),
          "changed",
        );

        assert.equal(await chatUnread(), false, "reading the chat marks it read");

        await new Bots(database).setArchived(reviewer.id, true);
        await assert.rejects(
          threads.manager.sendToAgent(message(reviewer.id, "Are you there?")),
          /read-only/,
          "an archived agent's chat takes no message",
        );

        assert.deepEqual(
          replies((await threads.manager.agentChat(reviewer.id)).events),
          ["Reviewer here."],
          "an archived agent keeps its chat",
        );

        const complete = await threads.manager.agentChat(dev.id);
        const newest = complete.events.at(-1);

        assert.ok(newest);
        const runsIn = (events: ReadonlyArray<{ runId: string }>) =>
          new Set(events.map((event) => event.runId)).size;

        assert.ok(runsIn(complete.events) > 5, "the chat holds more runs than a page's least");

        const { sequence, runId, createdAt } = newest;
        const sqlite = new Sqlite(filename);
        const insert = sqlite.prepare(
          "INSERT INTO thread_events (mission_id, thread_id, run_id, sequence, event) VALUES (NULL, ?, ?, ?, ?)",
        );

        sqlite.transaction(() => {
          for (let next = sequence + 1; next <= sequence + 1600; next++)
            insert.run(
              first.threadId,
              runId,
              next,
              JSON.stringify({
                type: "notice",
                level: "info",
                text: "A long run",
                missionId: null,
                runId,
                sequence: next,
                createdAt,
              }),
            );
        })();

        sqlite.close();

        const latest = await threads.manager.agentChat(dev.id);

        assert.equal(runsIn(latest.events), 5, "a page of long runs stops at its least runs");
        assert.equal(latest.more, true);

        const rest = await threads.manager.agentChat(dev.id, latest.cursor);

        assert.equal(rest.events.at(-1)?.sequence, latest.cursor - 1, "pages leave no gap");
        assert.equal(rest.more, false);

        await threads.manager.deleteAgent(dev.id);

        assert.equal(await database.bot(dev.id), null);
        assert.equal(await database.agentChat(dev.id), null);
        assert.ok(
          !(await database.snapshot()).threads.some((thread) => thread.id === first.threadId),
          "deleting the agent deletes its chat",
        );

        await assert.rejects(access(chatFolder), "the chat's folder goes with it");
        await assert.rejects(
          threads.manager.sendToAgent(message(dev.id, "Hello again")),
          /no longer exists/,
        );

        assert.equal(agent.unanswered(), 0);
        assert.deepEqual(threads.failures, []);

        await threads.manager.close();
        await database.close();

        console.log("agent chats: ok");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
