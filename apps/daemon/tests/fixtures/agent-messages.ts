import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { type Database, openDatabase } from "@chef/database";
import { type Author, type Mission, type ThreadEvent } from "@chef/domain";
import type { SendMessageCommand } from "@chef/protocol";
import {
  type Context,
  contentText,
  fauxAssistantMessage,
  fauxProvider,
  type FauxResponseStep,
  fauxText,
  fauxToolCall,
} from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { Bots } from "../../src/agents/bots";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  bash,
  createPantry,
  fauxModel,
  held,
  isolate,
  piAccounts,
  reply,
  routeScriptedSteps,
  said,
  Threads,
} from "../controlled-pi";
import { starterAgents } from "./starter-agents";

type MessageStart = Extract<ThreadEvent, { type: "message-start" }>;

type AgentMessage = Extract<ThreadEvent, { type: "agent-message" }>;

type ToolResult = { readonly text: string; readonly isError: boolean };

type ToolArguments = Record<string, string | boolean>;

const systemOf = (context: Context) =>
  JSON.stringify(
    context.messages.flatMap((message) =>
      message.role === "system" ? Object.values(message.sections ?? {}) : [],
    ),
  );

const speakers = ["Lead", "Dev", "Reviewer"] as const;

const speakerOf = (context: Context) =>
  speakers.find((name) => systemOf(context).includes(`You are ${name}, `)) ?? "Pi";

const lastPrompt = (context: Context) =>
  said(context.messages.findLast((message) => message.role === "user"));

const call = (id: string, name: string, args: ToolArguments) =>
  act(fauxToolCall(name, args, { id }));

const gated = (gate: string) =>
  fauxAssistantMessage(
    [
      fauxText("Installing."),
      fauxToolCall("bash", { command: `while [ ! -e '${gate}' ]; do sleep 0.02; done` }),
    ],
    { stopReason: "toolUse" },
  );

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-agent-messages-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });

        const queues = new Map<string, FauxResponseStep[]>();
        const prompts = new Map<string, string[]>();
        const systems = new Map<string, string>();
        const results = new Map<string, ToolResult>();
        const faux = fauxProvider({
          provider: "faux",
          models: [{ id: "m1" }],
          tokenSize: { min: 100_000, max: 100_000 },
        });

        const route: FauxResponseStep = (context, options, state, model) => {
          const speaker = speakerOf(context);
          const step = queues.get(speaker)?.shift();

          prompts.set(speaker, [...(prompts.get(speaker) ?? []), lastPrompt(context)]);
          systems.set(speaker, systemOf(context));

          for (const message of context.messages)
            if (message.role === "toolResult")
              results.set(message.toolCallId, {
                text: contentText(message.content),
                isError: message.isError,
              });

          if (!step) throw new Error(`${speaker} asked for a response the test never scripted.`);

          return step instanceof Function ? step(context, options, state, model) : step;
        };

        const scripted = routeScriptedSteps(faux);
        const pi = { provider: faux.provider, ...scripted };
        const speak = (speaker: string, ...steps: FauxResponseStep[]) => {
          queues.set(speaker, [...(queues.get(speaker) ?? []), ...steps]);
          scripted.script(...steps.map(() => route));
        };

        const databasePath = path.join(directory, "chef.sqlite");
        let database: Database = await openDatabase(databasePath);
        const bots = new Bots(database);
        await bots.seed(starterAgents());
        const pantryId = await database.createProject("Pantry", [repository]);
        const cellarId = await database.createProject("Cellar", []);
        const seeded = (await database.snapshot()).bots;
        const named = (name: string) => {
          const bot = seeded.find((item) => item.name === name);

          assert.ok(bot, `${name} is a starter agent.`);

          return bot;
        };

        const lead = named("Lead");
        const dev = named("Dev");
        const reviewer = named("Reviewer");
        const archie = await bots.create({
          name: "Archie",
          title: "Archived helper",
          description: "",
          instructions: "",
          harnessId: "pi",
          approvalMode: "auto",
          availability: { type: "everywhere" },
        });

        await bots.setArchived(archie.id, true);
        await bots.update(lead.id, {
          availability: { type: "selected-projects", projectIds: [pantryId] },
        });

        const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);
        let threads = new Threads(database, dataDirectory, accounts);
        const authorOf = (bot: { id: string; name: string }): Author => ({
          type: "bot",
          botId: bot.id,
          name: bot.name,
        });

        const quiet = () =>
          threads.settle(
            async () =>
              pi.unanswered() === 0 &&
              threads.manager.activity().length === 0 &&
              threads.manager.chatActivity().length === 0 &&
              (await database.snapshot()).heldMessages.length === 0,
          );

        const messagesIn = (threadId: string) => {
          const starts = threads.events.filter(
            (event): event is MessageStart =>
              event.type === "message-start" && threads.threadOf.get(event.runId) === threadId,
          );

          return starts.map((start) => ({
            runId: start.runId,
            role: start.role,
            author: start.author ?? null,
            text: threads.events
              .flatMap((event) =>
                event.type === "message-delta" && event.messageId === start.messageId
                  ? [event.text]
                  : [],
              )
              .join(""),
          }));
        };

        const agentMessagesIn = (threadId: string) =>
          threads.events.filter(
            (event): event is AgentMessage =>
              event.type === "agent-message" && threads.threadOf.get(event.runId) === threadId,
          );

        const toAgent = (botId: string, prompt: string) =>
          threads.manager.sendToAgent({
            type: "send-agent-message",
            botId,
            prompt,
            context: { mentions: [], attachmentIds: [] },
          });

        const toMission = (
          mission: Mission,
          prompt: string,
          mentions: SendMessageCommand["context"]["mentions"] = [],
        ) =>
          threads.manager.send({
            type: "send-message",
            missionId: mission.id,
            prompt,
            model: fauxModel,
            effort: null,
            approvalMode: "auto",
            context: { mentions, attachmentIds: [] },
          });

        const ownerOf = async (mission: Mission) =>
          (await database.snapshot()).missions.find((item) => item.id === mission.id)?.ownerBotId;

        speak("Dev", reply("Ready."));

        const devMission = await threads.manager.start({
          type: "start-mission",
          projectId: pantryId,
          agentAccountId,
          model: fauxModel,
          effort: null,
          approvalMode: "auto",
          mode: "checkout",
          prompt: "Fix the pantry door.",
          context: { mentions: [], attachmentIds: [] },
          ownerBotId: dev.id,
        });

        speak("Dev", reply("Cellar ready."));

        const cellarMission = await threads.manager.start({
          type: "start-mission",
          projectId: cellarId,
          agentAccountId,
          model: fauxModel,
          effort: null,
          approvalMode: "auto",
          mode: "worktree",
          prompt: "Stock the cellar.",
          context: { mentions: [], attachmentIds: [] },
          ownerBotId: dev.id,
        });

        await quiet();

        const leadChat = (await toAgent(lead.id, "Coordinate the pantry.")).threadId;

        speak(
          "Lead",
          call("to-reviewer", "message_agent", {
            agent: "Reviewer",
            message: "Please review the hinge.",
          }),
          call("to-nobody", "message_agent", { agent: "Nobody", message: "Hello?" }),
          call("to-archie", "message_agent", { agent: "Archie", message: "Hello?" }),
          call("to-self", "message_agent", { agent: "lead", message: "Hello?" }),
          call("to-mission", "message_mission", {
            mission: devMission.id,
            message: "Use brass screws.",
          }),
          call("to-cellar", "message_mission", {
            mission: cellarMission.id,
            message: "Never arrives.",
          }),
          reply("Done."),
        );

        speak("Reviewer", reply("Looks fine."));
        speak("Dev", reply("Brass it is."));
        await quiet();

        const reviewerChat = await database.agentChat(reviewer.id);

        assert.ok(reviewerChat, "messaging an agent opens its chat");
        assert.equal(results.get("to-reviewer")?.isError, false, results.get("to-reviewer")?.text);
        assert.equal(results.get("to-mission")?.isError, false, results.get("to-mission")?.text);
        assert.match(results.get("to-nobody")?.text ?? "", /no agent named Nobody/);
        assert.match(results.get("to-archie")?.text ?? "", /no agent named Archie/);
        assert.match(results.get("to-self")?.text ?? "", /That's you/);
        assert.match(results.get("to-cellar")?.text ?? "", /aren't available/);

        for (const id of ["to-nobody", "to-archie", "to-self", "to-cellar"])
          assert.equal(results.get(id)?.isError, true, `${id} is a tool error`);

        assert.deepEqual(
          messagesIn(reviewerChat).filter((message) => message.role === "user"),
          [
            {
              runId: messagesIn(reviewerChat)[0]!.runId,
              role: "user",
              author: authorOf(lead),
              text: "Please review the hinge.",
            },
          ],
          "the message lands in Reviewer's chat under Lead's name, and nothing else does",
        );

        assert.match(
          prompts.get("Reviewer")?.at(-1) ?? "",
          /Lead, another Chef agent, posted this message[\s\S]*Lead expects no answer[\s\S]*colleague's, not the user's[\s\S]*Please review the hinge\./,
          "Reviewer's turn reads the message as Lead's, a colleague's",
        );

        assert.deepEqual(
          messagesIn(reviewerChat).find((message) => message.role === "assistant")?.author,
          authorOf(reviewer),
          "the message starts Reviewer's turn",
        );

        const posted = messagesIn(devMission.id).find(
          (message) => message.role === "user" && message.author?.type === "bot",
        );

        assert.deepEqual(
          posted && { author: posted.author, text: posted.text },
          { author: authorOf(lead), text: "Use brass screws." },
          "message_mission posts in the Mission under Lead's name",
        );

        assert.ok(
          messagesIn(devMission.id).some(
            (message) =>
              message.runId === posted?.runId &&
              message.role === "assistant" &&
              message.text === "Brass it is.",
          ),
          "the owner gets a turn for the posted message",
        );

        assert.equal(await ownerOf(devMission), dev.id, "posting never changes the owner");
        assert.deepEqual(
          agentMessagesIn(leadChat).map(({ target, ask, stopped }) => ({ target, ask, stopped })),
          [
            {
              target: { type: "agent", botId: reviewer.id, name: "Reviewer" },
              ask: false,
              stopped: undefined,
            },
            {
              target: { type: "mission", missionId: devMission.id },
              ask: false,
              stopped: undefined,
            },
          ],
          "Lead's chat records each message it sent, and none it was refused",
        );

        assert.match(systems.get("Lead") ?? "", /Agent chat context supplied by Chef/);

        assert.equal(
          messagesIn(cellarMission.id).filter((message) => message.role === "user").length,
          1,
          "a refused message posts nothing",
        );

        const gate = path.join(directory, "install-gate");

        speak("Dev", gated(gate), reply("Switched to pnpm."));
        assert.equal(await toMission(devMission, "Install the dependencies."), "started");
        await threads.until(() =>
          messagesIn(devMission.id).some(
            (message) => message.role === "assistant" && message.text === "Installing.",
          ),
        );

        speak(
          "Lead",
          call("steer", "message_mission", { mission: devMission.id, message: "Use pnpm." }),
          reply("Told Dev."),
        );

        await toAgent(lead.id, "Tell Dev to use pnpm.");
        await threads.until(() =>
          messagesIn(devMission.id).some((message) => message.text === "Use pnpm."),
        );

        await writeFile(gate, "");
        await quiet();

        const install = messagesIn(devMission.id).find(
          (message) => message.text === "Install the dependencies.",
        );

        const steered = messagesIn(devMission.id).find((message) => message.text === "Use pnpm.");

        assert.equal(results.get("steer")?.isError, false, results.get("steer")?.text);
        assert.equal(steered?.runId, install?.runId, "the message reaches Dev's running turn");
        assert.deepEqual(steered?.author, authorOf(lead));
        assert.match(prompts.get("Dev")?.at(-1) ?? "", /Message from Lead:\nUse pnpm\./);

        speak(
          "Dev",
          call("delegate", "create_mission", {
            prompt: "Fix the hinge.",
            owner: "Reviewer",
            subMission: true,
          }),
          reply("Reviewer has the hinge in a sub-mission."),
        );

        speak("Reviewer", reply("Hinge fixed."));
        await toMission(devMission, "Delegate the hinge to @Reviewer in a sub-mission.", [
          { start: 22, end: 31, target: { type: "bot", botId: reviewer.id } },
        ]);

        await threads.until(() =>
          messagesIn(devMission.id).some(
            (message) => message.text === "Reviewer has the hinge in a sub-mission.",
          ),
        );

        const handedOver = (await database.snapshot()).missions.find(
          (mission) => mission.parentMissionId === devMission.id,
        );

        assert.equal(results.get("delegate")?.isError, false, results.get("delegate")?.text);
        assert.equal(handedOver?.ownerBotId, reviewer.id, "Reviewer owns the sub-mission");
        assert.equal(await ownerOf(devMission), dev.id, "Dev keeps the conversation");
        assert.ok(
          !threads.events.some(
            (event) =>
              event.type === "run-started" &&
              event.missionId === devMission.id &&
              event.agent?.botId === reviewer.id,
          ),
          "a mention alone gives Reviewer no turn in Dev's conversation",
        );

        await quiet();

        speak(
          "Dev",
          call("ask-lead", "ask_mentioned_agent", { agent: "Lead" }),
          call("ask-reviewer", "ask_mentioned_agent", { agent: "reviewer" }),
          reply("Checking with Reviewer."),
        );

        speak(
          "Reviewer",
          act(bash("collaborator-touch", "touch collaborator.txt")),
          reply("The hinge is fine."),
        );

        speak("Dev", reply("Thanks, Reviewer."));
        await toMission(devMission, "@Reviewer is the hinge fine?", [
          { start: 0, end: 9, target: { type: "bot", botId: reviewer.id } },
        ]);

        await quiet();

        const collaboration = threads.events.find(
          (event) =>
            event.type === "run-started" &&
            event.missionId === devMission.id &&
            event.agent?.botId === reviewer.id,
        );

        assert.match(results.get("ask-lead")?.text ?? "", /doesn't mention Lead/);
        assert.equal(results.get("ask-reviewer")?.isError, false);
        assert.ok(collaboration, "Reviewer gets a turn of its own in the Mission");
        assert.match(systems.get("Reviewer") ?? "", /Project context supplied by Chef/);
        assert.match(
          results.get("collaborator-touch")?.text ?? "",
          /read-only/,
          "the collaborator can't run commands in the Mission",
        );

        await assert.rejects(
          access(path.join(repository.repositoryPath, "collaborator.txt")),
          "the collaborator changed nothing in the workspace",
        );

        assert.deepEqual(
          messagesIn(devMission.id).filter((message) => message.runId === collaboration.runId),
          [],
          "the collaborator's answer isn't streamed as a reply",
        );

        const answer = messagesIn(devMission.id).find(
          (message) => message.text === "The hinge is fine.",
        );

        assert.deepEqual(
          answer && { role: answer.role, author: answer.author },
          { role: "user", author: authorOf(reviewer) },
          "the collaborator's answer is posted in the conversation under its name",
        );

        assert.match(
          prompts.get("Dev")?.at(-1) ?? "",
          /Reviewer, an agent the user mentioned in this Mission[\s\S]*The hinge is fine\./,
          "the owner receives the collaborator's message",
        );

        assert.ok(
          messagesIn(devMission.id).some((message) => message.text === "Thanks, Reviewer."),
        );

        assert.equal(await ownerOf(devMission), dev.id, "a collaborator never becomes the owner");

        speak(
          "Lead",
          call("ask", "message_agent", {
            agent: "Reviewer",
            message: "Is the lock safe?",
            ask: true,
          }),
          reply("Asked Reviewer."),
          reply("Thanks, noted."),
        );

        speak("Reviewer", reply("The lock is safe."));
        await toAgent(lead.id, "Ask Reviewer about the lock.");
        await quiet();

        assert.match(
          prompts.get("Reviewer")?.at(-1) ?? "",
          /Lead asked for an answer: your last message of this turn goes back to Lead\.[\s\S]*Is the lock safe\?/,
        );

        const answered = messagesIn(leadChat).find(
          (message) => message.role === "user" && message.text === "The lock is safe.",
        );

        assert.deepEqual(
          answered?.author,
          authorOf(reviewer),
          "Reviewer's last message of its turn comes back to Lead's chat under Reviewer's name",
        );

        assert.match(
          prompts.get("Lead")?.at(-1) ?? "",
          /Answer from Reviewer:\nThe lock is safe\./,
        );

        assert.ok(
          messagesIn(leadChat).some(
            (message) => message.runId === answered?.runId && message.text === "Thanks, noted.",
          ),
          "the answer starts Lead's turn",
        );

        assert.deepEqual(
          agentMessagesIn(leadChat).at(-1) && {
            target: agentMessagesIn(leadChat).at(-1)!.target,
            ask: agentMessagesIn(leadChat).at(-1)!.ask,
          },
          { target: { type: "agent", botId: reviewer.id, name: "Reviewer" }, ask: true },
        );

        const ping = (id: string, agent: string, message: string) =>
          call(id, "message_agent", { agent, message });

        speak(
          "Lead",
          ping("ping-1", "Reviewer", "Ping 1."),
          reply("Pinged."),
          ping("ping-2", "Reviewer", "Ping 2."),
          reply("Pinged again."),
          ping("ping-3", "Reviewer", "Ping 3."),
          reply("Stopped."),
        );

        speak(
          "Reviewer",
          ping("pong-1", "Lead", "Pong 1."),
          reply("Ponged."),
          ping("pong-2", "Lead", "Pong 2."),
          reply("Ponged again."),
        );

        await toAgent(lead.id, "Play ping-pong with Reviewer.");
        await quiet();

        for (const id of ["ping-1", "pong-1", "ping-2", "pong-2"])
          assert.equal(results.get(id)?.isError, false, `${id}: ${results.get(id)?.text}`);

        assert.equal(results.get("ping-3")?.isError, true);
        assert.match(results.get("ping-3")?.text ?? "", /4 messages back and forth/);
        assert.deepEqual(
          agentMessagesIn(leadChat).at(-1)?.stopped,
          "exchange",
          "the stop is recorded in Lead's chat, with its reason",
        );

        assert.ok(
          !messagesIn(reviewerChat).some((message) => message.text === "Ping 3."),
          "the refused message never reaches Reviewer",
        );

        speak(
          "Lead",
          ping("note-1", "Reviewer", "Same note."),
          ping("note-2", "Reviewer", "Same note."),
          reply("Sent once."),
        );

        speak("Reviewer", reply("Got the note."));
        await toAgent(lead.id, "Send Reviewer a note.");
        await quiet();

        assert.equal(
          results.get("note-1")?.isError,
          false,
          "a message from the user starts the limits fresh",
        );

        assert.match(results.get("note-2")?.text ?? "", /same message was already sent/);
        assert.equal(agentMessagesIn(leadChat).at(-1)?.stopped, "repeat");
        assert.equal(
          messagesIn(reviewerChat).filter((message) => message.text === "Same note.").length,
          1,
        );

        const stalled = held();

        speak(
          "Lead",
          call("ask-oven", "message_agent", {
            agent: "Reviewer",
            message: "Is the oven on?",
            ask: true,
          }),
          reply("Asked about the oven."),
        );

        speak("Reviewer", stalled.step);
        await toAgent(lead.id, "Ask Reviewer about the oven.");
        await stalled.reached;
        await threads.settle(async () => threads.manager.chatActivity().length === 1);
        await threads.manager.close();
        await database.close();

        database = await openDatabase(databasePath);
        await database.interruptThreadRuns();

        const reopened = await piAccounts(database, dataDirectory, pi);

        threads = new Threads(database, dataDirectory, reopened.accounts);
        speak("Lead", reply("Okay, no answer about the oven."));
        await threads.manager.recover();
        await quiet();

        assert.match(
          prompts.get("Lead")?.at(-1) ?? "",
          /Answer from Reviewer:\n(Reviewer ended its turn without an answer\.|Stopped\.)/,
          "a pending answer survives the restart and reaches the asking chat",
        );

        assert.equal((await database.pendingAsks()).length, 0);
        assert.equal(pi.unanswered(), 0);
        assert.deepEqual(threads.failures, []);
        await threads.manager.close();
        await database.close();

        database = await openDatabase(path.join(directory, "limits.sqlite"));

        const send = (sender: string, peer: string, text: string) => {
          const id = randomUUID();
          const threadId = randomUUID();

          return database.sendAgentMessage({
            id,
            kind: "message",
            senderBotId: sender,
            senderName: "Sender",
            peer,
            originThreadId: randomUUID(),
            targetThreadId: threadId,
            text,
            ask: false,
            answers: null,
            held: {
              message: {
                id,
                missionId: null,
                threadId,
                prompt: text,
                context: { mentions: [], attachments: [] },
              },
              request: "{}",
            },
          });
        };

        const [left, right] = [randomUUID(), randomUUID()];

        for (let index = 0; index < 20; index += 1)
          assert.equal(
            await send(index % 2 ? right : left, index % 2 ? left : right, `Note ${index}.`),
            "sent",
          );

        assert.equal(
          await send(left, right, "One too many."),
          "rate",
          "at most 20 messages between two agents in 5 minutes",
        );

        assert.equal(await send(left, randomUUID(), "Someone else."), "sent");
        await database.resetAgentMessages(right);
        assert.equal(await send(left, right, "After the user spoke."), "sent");
        await database.close();

        process.stdout.write(
          "Agents messaged each other's chats and Missions under their names, starting or steering the receiver's turn; asks came back as answers, across a restart; mentioned agents answered read-only as collaborators; unknown, archived and unavailable targets got tool errors; and loops stopped at Chef's limits until the user spoke.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
