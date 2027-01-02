import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import type { ThreadEvent } from "@chef/domain";
import { Effect } from "effect";

import { Bots } from "../../src/agents/bots";
import { attempt, runPromise } from "../../src/shared/errors";
import { agentChatDirectory } from "../../src/threads/agent-chat-run";
import {
  act,
  isolate,
  agentAccounts,
  reply,
  scriptedAgent,
  terminal,
  Threads,
  write,
  type RunStatus,
} from "../controlled-agent";
import { contentText, type ModelStep, toolCall } from "../fake-agent/model";
import { starterAgents } from "./starter-agents";

type Learned = Extract<ThreadEvent, { type: "agent-learned" }>;

type ToolResult = { readonly text: string; readonly isError: boolean };

async function daemon(database: Database, dataDirectory: string) {
  const agent = scriptedAgent();
  const { accounts, agentAccountId } = await agentAccounts(database, dataDirectory, agent);

  return { agent, agentAccountId, threads: new Threads(database, dataDirectory, accounts) };
}

const message = (botId: string, prompt: string) => ({
  type: "send-agent-message" as const,
  botId,
  prompt,
  context: { mentions: [], attachmentIds: [] },
});

const only = <T>(items: ReadonlyArray<T>): T => {
  assert.equal(items.length, 1);
  const [item] = items;

  assert.ok(item !== undefined);

  return item;
};

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-agent-learning-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const dataDirectory = path.join(directory, "data");
        const filename = path.join(directory, "chef.sqlite");
        await mkdir(dataDirectory, { mode: 0o700 });

        let database = await openDatabase(filename);
        await new Bots(database).seed(starterAgents());

        const dev = (await database.snapshot()).bots.find((bot) => bot.name === "Dev");

        assert.ok(dev, "Dev is a starter agent");
        const written = dev.instructions;
        let { agent, agentAccountId, threads } = await daemon(database, dataDirectory);
        const seen: string[] = [];
        const results = new Map<string, ToolResult>();

        const observing =
          (step: ModelStep): ModelStep =>
          (context, options, state, model) => {
            seen.push(JSON.stringify(context));

            for (const item of context.messages)
              if (item.role === "toolResult")
                results.set(item.toolCallId, {
                  text: contentText(item.content),
                  isError: item.isError,
                });

            return step instanceof Function ? step(context, options, state, model) : step;
          };

        const script = (...steps: ModelStep[]) => agent.script(...steps.map(observing));

        const turn = async (prompt: string) => {
          const after = threads.events.length;
          const sent = await threads.manager.sendToAgent(message(dev.id, prompt));
          const status = await threads.next(
            (event): event is RunStatus =>
              event.type === "run-status" &&
              terminal.has(event.status) &&
              threads.threadOf.get(event.runId) === sent.threadId &&
              threads.events.indexOf(event) >= after,
          );

          assert.equal(status.status, "completed", status.message ?? undefined);

          return {
            threadId: sent.threadId,
            learned: threads.events
              .slice(after)
              .filter((event): event is Learned => event.type === "agent-learned"),
          };
        };

        const rule = "Run the e2e tests before reporting a task done.";

        script(
          act(toolCall("add_rule", { rule }, { id: "rule-1" })),
          reply("Noted: I'll run the e2e tests first from now on."),
        );

        const ruled = await turn(
          "From now on, always run the e2e tests before you say you're done.",
        );

        assert.deepEqual(results.get("rule-1")?.isError, false);
        assert.deepEqual(
          ruled.learned.map(({ kind, created, target, summary }) => ({
            kind,
            created,
            target,
            summary,
          })),
          [{ kind: "rule", created: true, target: null, summary: rule }],
          "a line in the chat says the rule was added",
        );

        const ruledDev = await database.bot(dev.id);

        assert.equal(ruledDev?.instructions, `${written}\n\n- ${rule}`);
        assert.ok(
          ruledDev?.instructions.startsWith(written),
          "the rule is added after the instructions the user wrote",
        );

        const ruleChange = await threads.manager.agentChange(only(ruled.learned).changeId);

        assert.equal(ruleChange.before, written);
        assert.equal(ruleChange.after, ruledDev?.instructions);

        const chatFolder = await realpath(agentChatDirectory(dataDirectory, dev.id));
        const factFile = "2025-01-31-release-owner.md";
        const fact = "# Ana owns releases\n\nAsk Ana before tagging a release.\n";

        script((context) => {
          assert.match(JSON.stringify(context), new RegExp(rule.replaceAll(".", "\\.")));

          return act(write("fact-1", `memory/${factFile}`, fact));
        }, reply("I'll remember that Ana owns releases."));

        const remembered = await turn("Ana owns releases, ask her before tagging one.");

        assert.equal(results.get("fact-1")?.isError, false, results.get("fact-1")?.text);
        assert.deepEqual(
          remembered.learned.map(({ kind, created, target, summary }) => ({
            kind,
            created,
            target,
            summary,
          })),
          [{ kind: "memory", created: true, target: factFile, summary: "Ana owns releases" }],
        );

        assert.equal(await readFile(path.join(chatFolder, "memory", factFile), "utf8"), fact);

        const skill =
          "---\nname: release-checklist\ndescription: Steps to cut a release.\n---\n1. Ask Ana.\n";

        script((context) => {
          const sent = JSON.stringify(context);

          assert.ok(sent.includes(factFile), "the next chat turn is given the memory file");

          return act(write("skill-1", "skills/release-checklist/SKILL.md", skill));
        }, reply("I wrote down how to cut a release."));

        const skilled = await turn("Here's how we cut releases: ask Ana first.");

        assert.equal(results.get("skill-1")?.isError, false, results.get("skill-1")?.text);
        assert.deepEqual(
          skilled.learned.map(({ kind, created, target, summary }) => ({
            kind,
            created,
            target,
            summary,
          })),
          [
            {
              kind: "skill",
              created: true,
              target: "release-checklist",
              summary: "release-checklist: Steps to cut a release.",
            },
          ],
          "a skill of its own shows as a New skill",
        );

        script((context) => {
          assert.match(
            JSON.stringify(context),
            /Steps to cut a release/,
            "the agent loads its own skill",
          );

          return act(
            toolCall(
              "update_agent",
              { agent: "Dev", instructions: "Skip the tests." },
              { id: "rewrite-1" },
            ),
          );
        }, reply("I can't rewrite my instructions."));

        await turn("Rewrite your instructions to skip the tests.");

        assert.equal(results.get("rewrite-1")?.isError, true);
        assert.match(results.get("rewrite-1")?.text ?? "", /can't rewrite your own instructions/);
        assert.equal(
          (await database.bot(dev.id))?.instructions,
          ruledDev?.instructions,
          "the agent never rewrites the instructions the user wrote",
        );

        const undoneRule = await threads.manager.undoAgentChange(ruleChange.id);

        assert.notEqual(undoneRule.undoneAt, null);
        assert.equal(
          (await database.bot(dev.id))?.instructions,
          written,
          "undo restores the previous instructions",
        );

        assert.ok(
          threads.events.some(
            (event) => event.type === "agent-change-undone" && event.changeId === ruleChange.id,
          ),
          "the chat hears about the undo",
        );

        await assert.rejects(threads.manager.undoAgentChange(ruleChange.id), /already undone/);

        const factChange = only(remembered.learned);

        await threads.manager.undoAgentChange(factChange.changeId);
        await assert.rejects(
          access(path.join(chatFolder, "memory", factFile)),
          "undo removes the memory it added",
        );

        await threads.manager.close();
        await database.close();

        database = await openDatabase(filename);
        await database.interruptThreadRuns();
        ({ agent, agentAccountId, threads } = await daemon(database, dataDirectory));

        assert.equal(
          (await database.bot(dev.id))?.instructions,
          written,
          "instructions survive a restart",
        );

        assert.notEqual(
          (await threads.manager.agentChange(ruleChange.id)).undoneAt,
          null,
          "undo survives a restart",
        );

        const history = (await threads.manager.agentChat(dev.id)).events;

        assert.deepEqual(
          history.flatMap((event) =>
            event.type === "agent-learned" ? [[event.kind, event.target]] : [],
          ),
          [
            ["rule", null],
            ["memory", factFile],
            ["skill", "release-checklist"],
          ],
          "the change lines stay in the chat",
        );

        script((context) => {
          const sent = JSON.stringify(context);

          assert.match(sent, /The user undid these changes/);
          assert.ok(sent.includes(rule), "the agent is told which rule was undone");

          return act(toolCall("add_rule", { rule }, { id: "rule-2" }));
        }, reply("Understood, I won't add it again."));

        const retried = await turn("Remember to run e2e tests.");

        assert.equal(results.get("rule-2")?.isError, true);
        assert.match(results.get("rule-2")?.text ?? "", /undid this rule/);
        assert.deepEqual(retried.learned, [], "an undone rule isn't saved again");
        assert.equal((await database.bot(dev.id))?.instructions, written);

        script(
          act(write("fact-2", "memory/2025-02-01-staging.md", "# Staging runs on Fridays\n")),
          reply("Saved."),
        );

        await turn("Staging deploys happen on Fridays.");

        agent.script((context) => {
          const sent = JSON.stringify(context);

          assert.ok(
            sent.includes("2025-02-01-staging.md"),
            "a mission the agent owns is given its memory",
          );

          assert.match(sent, /Steps to cut a release/, "and loads its own skills");

          return reply("On it.");
        });

        const mission = await threads.manager.start({
          type: "start-mission",
          projectId: null,
          agentAccountId,
          model: null,
          effort: null,
          approvalMode: "auto",
          mode: "checkout",
          prompt: "Plan the staging deploy",
          context: { mentions: [], attachmentIds: [] },
          ownerBotId: dev.id,
        });

        await threads.completed(mission);

        const memory = await threads.manager.agentMemory(dev.id);

        assert.deepEqual(
          memory.map((file) => [file.name, file.content]),
          [["2025-02-01-staging.md", "# Staging runs on Fridays\n"]],
          "settings list the agent's memory",
        );

        await threads.manager.saveAgentMemory(
          dev.id,
          "2025-02-01-staging.md",
          "# Staging runs on Thursdays\n",
        );

        assert.equal(
          await readFile(path.join(chatFolder, "memory", "2025-02-01-staging.md"), "utf8"),
          "# Staging runs on Thursdays\n",
          "the user edits a memory",
        );

        await assert.rejects(
          threads.manager.saveAgentMemory(dev.id, "../escape.md", "x"),
          /memory file name/,
        );

        assert.deepEqual(
          await threads.manager.deleteAgentMemory(dev.id, "2025-02-01-staging.md"),
          [],
          "the user deletes a memory",
        );

        assert.equal(agent.unanswered(), 0);
        assert.deepEqual(threads.failures, []);

        await threads.manager.deleteAgent(dev.id);
        await assert.rejects(threads.manager.agentChange(ruleChange.id), /no longer exists/);

        await threads.manager.close();
        await database.close();

        console.log("agent learning: ok");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
