import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { ThreadEvent } from "@chef/domain";
import { Effect } from "effect";

import { Bots } from "../../src/agents/bots";
import { LiveSessions } from "../../src/agents/live-sessions";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  held,
  isolate,
  agentAccounts,
  reply,
  said,
  scriptedAgent,
  Threads,
} from "../controlled-agent";
import type { ModelStep } from "../fake-agent/model";
import { starterAgents } from "./starter-agents";

type MessageStart = Extract<ThreadEvent, { type: "message-start" }>;

class SteerlessSessions extends LiveSessions {
  override lease(...input: Parameters<LiveSessions["lease"]>) {
    return super.lease(...input).pipe(Effect.map((session) => ({ ...session, steer: undefined })));
  }
}

const answers = (events: ReadonlyArray<ThreadEvent>, runs?: ReadonlySet<string>) =>
  events.filter(
    (event): event is MessageStart =>
      event.type === "message-start" &&
      event.role === "assistant" &&
      (!runs || runs.has(event.runId)),
  );

const reacted = (events: ReadonlyArray<ThreadEvent>) =>
  events.flatMap((event) =>
    event.type === "message-start" && event.context?.reaction ? [event.context.reaction.emoji] : [],
  );

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-reactions-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });
        const database = await openDatabase(path.join(directory, "chef.sqlite"));
        const agent = scriptedAgent();
        const { accounts, agentAccountId } = await agentAccounts(database, dataDirectory, agent);
        const threads = new Threads(database, dataDirectory, accounts, {
          sessions: new SteerlessSessions(),
        });

        const seen: string[] = [];
        const observed =
          (text: string): ModelStep =>
          (context) => {
            seen.push(said(context.messages.findLast((entry) => entry.role === "user")));

            return reply(text);
          };

        await new Bots(database).seed(starterAgents());

        agent.script(reply("Shall I open the pull request?"));
        const mission = await threads.start(null, agentAccountId, "auto", "Add a dark mode.");

        await threads.completed(mission);

        const [question] = answers(threads.events);

        assert.ok(question, "the agent answered");

        const on = {
          missionId: mission.id,
          threadId: mission.id,
          messageId: question.messageId,
        };

        agent.script(observed("Opening it."));
        assert.equal(
          await threads.manager.react({ type: "react-to-message", ...on, emoji: "👍" }),
          "started",
          "a reaction starts the agent's turn",
        );

        await threads.until(() => threads.outcomes(mission.id).length === 2);
        assert.match(
          seen[0] ?? "",
          /I reacted with 👍 to your message:\n\n> Shall I open the pull request\?/,
        );

        assert.deepEqual(reacted(threads.events), ["👍"]);

        await assert.rejects(
          threads.manager.react({ type: "react-to-message", ...on, emoji: "👍" }),
          /already reacted/,
        );

        const working = held();

        agent.script(working.step);
        await threads.manager.react({ type: "react-to-message", ...on, emoji: "👀" });
        await working.reached;

        assert.equal(
          await threads.manager.react({ type: "react-to-message", ...on, emoji: "🎉" }),
          "held",
          "a reaction waits like a message while the agent can't take it",
        );

        await threads.manager.react({ type: "react-to-message", ...on, emoji: "👎" });
        assert.equal((await threads.held(mission.id)).length, 2);
        await threads.manager.removeReaction({ type: "remove-reaction", ...on, emoji: "👎" });
        assert.equal((await threads.held(mission.id)).length, 1, "a waiting reaction is withdrawn");

        agent.script(observed("Glad you like it."));
        await threads.manager.cancel(mission.id);
        await threads.until(() => threads.outcomes(mission.id).length === 4);
        assert.match(seen[1] ?? "", /I reacted with 🎉/);
        assert.deepEqual(reacted(threads.events), ["👍", "👀", "🎉"]);

        await threads.manager.removeReaction({ type: "remove-reaction", ...on, emoji: "👍" });

        const removed = threads.events.at(-1);

        assert.ok(removed?.type === "reaction-removed" && removed.emoji === "👍");
        assert.equal(threads.outcomes(mission.id).length, 4, "taking one back starts nothing");

        agent.script(observed("On it again."));
        assert.equal(
          await threads.manager.react({ type: "react-to-message", ...on, emoji: "👍" }),
          "started",
          "a reaction taken back can be given again",
        );

        await threads.until(() => threads.outcomes(mission.id).length === 5);

        await assert.rejects(
          threads.manager.react({
            type: "react-to-message",
            ...on,
            messageId: mission.id,
            emoji: "👍",
          }),
          /no longer part of the conversation/,
        );

        const dev = (await database.bots()).find((bot) => bot.name === "Dev");

        assert.ok(dev);
        agent.script(reply("Hi, Dev here."), observed("Thanks!"));

        const chat = await threads.manager.sendToAgent({
          type: "send-agent-message",
          botId: dev.id,
          prompt: "Hello",
          context: { mentions: [], attachmentIds: [] },
        });

        const chatRuns = () =>
          new Set(
            [...threads.threadOf].flatMap(([run, thread]) =>
              thread === chat.threadId ? [run] : [],
            ),
          );

        const chatEnds = () =>
          threads.events.filter(
            (event) =>
              event.type === "run-status" &&
              event.status === "completed" &&
              chatRuns().has(event.runId),
          ).length;

        await threads.until(() => chatEnds() === 1);
        const [hello] = answers(threads.events, chatRuns());

        assert.ok(hello);
        assert.equal(
          await threads.manager.react({
            type: "react-to-message",
            missionId: null,
            threadId: chat.threadId,
            messageId: hello.messageId,
            emoji: "❤️",
          }),
          "started",
          "a reaction starts the agent in its own chat too",
        );

        await threads.until(() => chatEnds() === 2);
        assert.match(seen.at(-1) ?? "", /I reacted with ❤️ to your message:\n\n> Hi, Dev here\./);

        assert.deepEqual(threads.failures, []);
        await threads.manager.close();
        await database.close();
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
