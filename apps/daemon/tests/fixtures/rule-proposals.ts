import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import { type ApprovalMode, subagentToolName, type ThreadEvent } from "@chef/domain";
import type { SendMessageCommand } from "@chef/protocol";
import { Effect } from "effect";

import { Bots } from "../../src/agents/bots";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  fakeModel,
  isolate,
  agentAccounts,
  reply,
  scriptedAgent,
  terminal,
  Threads,
  type RunStatus,
} from "../controlled-agent";
import { type ModelContext, contentText, toolCall } from "../fake-agent/model";
import { starterAgents } from "./starter-agents";

type Proposed = Extract<ThreadEvent, { type: "rule-proposed" }>;

const systemOf = (context: ModelContext) =>
  JSON.stringify(context.messages.filter((message) => message.role === "system"));

const canPropose = (context: ModelContext) =>
  context.messages.some(
    (message) =>
      message.role === "system" &&
      (message.toolsAdded ?? []).some((tool) => tool.name === "propose_rule"),
  );

const resultOf = (context: ModelContext, callId: string) => {
  const result = context.messages.findLast(
    (message) => message.role === "toolResult" && message.toolCallId === callId,
  );

  assert.ok(result?.role === "toolResult", `${callId} was answered`);

  return { text: contentText(result.content), isError: result.isError };
};

const propose = (rule: string, id = "propose") => toolCall("propose_rule", { rule }, { id });

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-rule-proposals-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const dataDirectory = path.join(directory, "data");
        const filename = path.join(directory, "chef.sqlite");
        await mkdir(dataDirectory, { mode: 0o700 });

        const start = async (database: Database) => {
          const agent = scriptedAgent();
          const { accounts, agentAccountId } = await agentAccounts(database, dataDirectory, agent);

          return { agent, agentAccountId, threads: new Threads(database, dataDirectory, accounts) };
        };

        let database = await openDatabase(filename);
        await new Bots(database).seed(starterAgents());
        const seeded = (await database.snapshot()).bots;
        const dev = seeded.find((bot) => bot.name === "Dev");
        const reviewer = seeded.find((bot) => bot.name === "Reviewer");

        assert.ok(dev && reviewer, "Dev and Reviewer are starter agents");

        const written = dev.instructions;
        let { agent, agentAccountId, threads } = await start(database);
        const instructions = async () => (await database.bot(dev.id))?.instructions;

        const ended = (missionId: string) =>
          threads.next(
            (event): event is RunStatus =>
              event.type === "run-status" &&
              event.missionId === missionId &&
              terminal.has(event.status) &&
              !threads.events.some(
                (other) =>
                  other.type === "run-started" &&
                  other.runId === event.runId &&
                  other.kind === "subagent",
              ),
          );

        const mission = async (
          prompt: string,
          ownerBotId: string | null = dev.id,
          approvalMode: ApprovalMode = "auto",
        ) => {
          const started = await threads.manager.start({
            type: "start-mission",
            projectId: null,
            agentAccountId,
            model: fakeModel,
            effort: null,
            approvalMode,
            mode: "checkout",
            prompt,
            context: { mentions: [], attachmentIds: [] },
            ownerBotId,
          });

          const status = await ended(started.id);

          assert.equal(status.status, "completed", status.message ?? undefined);

          return started.id;
        };

        const say = async (
          missionId: string,
          prompt: string,
          mentions: SendMessageCommand["context"]["mentions"] = [],
        ) => {
          const after = threads.events.length;

          await threads.manager.send({
            type: "send-message",
            missionId,
            prompt,
            model: fakeModel,
            effort: null,
            approvalMode: "auto",
            context: { mentions, attachmentIds: [] },
          });

          await threads.until(
            () =>
              agent.unanswered() === 0 &&
              threads.events
                .slice(after)
                .some((event) => event.type === "run-status" && terminal.has(event.status)),
          );
        };

        const proposedIn = (missionId: string) =>
          threads.events.filter(
            (event): event is Proposed =>
              event.type === "rule-proposed" && event.missionId === missionId,
          );

        const proposalIn = (missionId: string) => {
          const [proposal, ...others] = proposedIn(missionId);

          assert.ok(proposal, "the mission holds a proposal");
          assert.deepEqual(others, []);

          return proposal;
        };

        const rule = "Never edit generated files.";

        agent.script(
          (context) => {
            assert.ok(canPropose(context), "an agent with no memory and no skill can propose");
            assert.match(systemOf(context), /propose it with propose_rule/);

            return act(propose(rule), propose("Write short commits.", "second"));
          },
          (context) => {
            assert.equal(resultOf(context, "propose").isError, false);
            assert.match(resultOf(context, "propose").text, /Nothing is saved unless/);
            assert.equal(resultOf(context, "second").isError, true);
            assert.match(resultOf(context, "second").text, /already proposed a rule this turn/);

            return reply("I left the generated file alone.");
          },
        );

        const first = await mission("From now on, never edit generated files.");
        const proposal = proposalIn(first);

        assert.equal(proposal.rule, rule);
        assert.equal(await instructions(), written, "nothing changes until the user saves");

        const end = threads.events.indexOf(await ended(first));

        assert.ok(
          threads.events.indexOf(proposal) < end &&
            threads.events.indexOf(proposal) >
              threads.events.findLastIndex((event) => event.type === "message-end"),
          "the proposal follows the reply, and the run ends without waiting for the answer",
        );

        assert.deepEqual(threads.manager.activity(), [], "the mission doesn't wait for the user");

        agent.script(act(propose("  never edit   GENERATED files. ")), (context) => {
          assert.match(resultOf(context, "propose").text, /already waits/);

          return reply("Still following it.");
        });

        const repeated = await mission("Never edit generated files, as I said.");

        assert.deepEqual(proposedIn(repeated), [], "a waiting rule isn't shown twice");

        await threads.manager.close();
        await database.close();
        database = await openDatabase(filename);
        await database.interruptThreadRuns();
        ({ agent, agentAccountId, threads } = await start(database));

        const edited = "Never edit generated files: change their source.";

        await assert.rejects(
          threads.manager.saveRuleProposal(proposal.proposalId, "x".repeat(301)),
          /under 300 characters/,
        );

        await assert.rejects(
          threads.manager.saveRuleProposal(proposal.proposalId, "  "),
          /one short sentence/,
        );

        const saved = await threads.manager.saveRuleProposal(proposal.proposalId, edited);

        assert.equal(saved.summary, edited, "the user's own wording is what gets saved");
        assert.equal(saved.before, written);
        assert.equal(await instructions(), `${written}\n\n- ${edited}`);
        assert.ok(
          threads.events.some(
            (event) =>
              event.type === "agent-learned" &&
              event.missionId === first &&
              event.proposalId === proposal.proposalId &&
              event.changeId === saved.id,
          ),
          "the mission shows the rule line in place of the proposal",
        );

        await assert.rejects(
          threads.manager.saveRuleProposal(proposal.proposalId, edited),
          /already answered/,
        );

        await assert.rejects(
          threads.manager.refuseRuleProposal(proposal.proposalId),
          /already answered/,
        );

        agent.script(
          (context) => {
            assert.ok(systemOf(context).includes(edited), "the rule applies to its next mission");

            return act(propose(edited));
          },
          (context) => {
            assert.match(resultOf(context, "propose").text, /already in your instructions/);

            return reply("On it.");
          },
        );

        assert.deepEqual(proposedIn(await mission("Regenerate the client.")), []);

        await threads.manager.undoAgentChange(saved.id);
        assert.equal(await instructions(), written);
        assert.ok(
          threads.events.some(
            (event) =>
              event.type === "agent-change-undone" &&
              event.missionId === first &&
              event.changeId === saved.id,
          ),
          "the mission hears about the undo",
        );

        agent.script(
          (context) => {
            assert.match(systemOf(context), /The user declined these rules/);

            return act(propose(edited), propose(rule, "original"));
          },
          (context) => {
            for (const call of ["propose", "original"])
              assert.match(resultOf(context, call).text, /already declined this rule/);

            return reply("Fine.");
          },
        );

        assert.deepEqual(proposedIn(await mission("Never edit generated files.")), []);

        const modes: ReadonlyArray<ApprovalMode> = ["ask", "auto", "yolo"];

        for (const mode of modes) {
          const text = `Use the ${mode} checklist.`;

          agent.script(act(propose(text)), reply("Done."));

          const asked = await mission(`Always use the ${mode} checklist.`, dev.id, mode);

          assert.deepEqual(threads.requestedCallIds(asked), [], "proposing needs no approval");
          assert.equal(await instructions(), written, `${mode} saves nothing by itself`);

          await threads.manager.refuseRuleProposal(proposalIn(asked).proposalId);
          assert.ok(
            threads.events.some(
              (event) => event.type === "rule-refused" && event.missionId === asked,
            ),
          );

          agent.script(act(propose(text)), (context) => {
            assert.match(resultOf(context, "propose").text, /already declined this rule/);

            return reply("Understood.");
          });

          await say(asked, "Use the checklist.");
          assert.equal(proposedIn(asked).length, 1, "a refused rule isn't proposed again here");

          agent.script(act(propose(text)), (context) => {
            assert.match(resultOf(context, "propose").text, /already declined this rule/);

            return reply("Understood.");
          });

          assert.deepEqual(proposedIn(await mission("Checklist, please.")), [], "nor elsewhere");
        }

        agent.script((context) => {
          assert.equal(
            canPropose(context),
            false,
            "Chef without an agent has nothing to propose to",
          );

          return reply("Hello.");
        });

        await mission("Always greet me.", null);

        const helpers: boolean[] = [];

        agent.script(
          act(
            toolCall(
              subagentToolName,
              { tasks: [{ task: "Look around.", readOnly: true }] },
              { id: "child" },
            ),
          ),
          (context) => {
            assert.match(systemOf(context), /You are a sub-agent/);
            helpers.push(canPropose(context));

            return reply("Nothing here.");
          },
          reply("My sub-agent found nothing."),
        );

        const helped = await mission("Look around with a sub-agent.");

        const discussing = (context: ModelContext) => {
          if (systemOf(context).includes("You are Reviewer, ")) helpers.push(canPropose(context));

          return reply("Looks fine.");
        };

        agent.script(
          act(toolCall("ask_mentioned_agent", { agent: "Reviewer" }, { id: "ask" })),
          discussing,
          discussing,
          discussing,
        );

        await say(helped, "@Reviewer is this fine?", [
          { start: 0, end: 9, target: { type: "bot", botId: reviewer.id } },
        ]);

        assert.deepEqual(helpers, [false, false], "helpers can't propose rules");

        agent.script(act(propose("Check twice.")), reply("Checked."));

        const late = proposalIn(await mission("Always check twice."));

        await threads.manager.deleteAgent(dev.id);
        await assert.rejects(
          threads.manager.saveRuleProposal(late.proposalId, late.rule),
          /Dev is archived|was deleted/,
        );

        assert.equal(agent.unanswered(), 0);
        assert.deepEqual(threads.failures, []);

        await threads.manager.close();
        await database.close();

        console.log("rule proposals: ok");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
