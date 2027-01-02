import { randomUUID } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import {
  type Bot,
  type MessageContext,
  type Mission,
  type Project,
  threadGenerativeUi,
} from "@chef/domain";
import { Effect } from "effect";

import type { ResolvedAgentAccount } from "../agents/accounts";
import {
  agentSkillNames,
  agentSkillsFolder,
  type Learned,
  learnedChanges,
  learningGuide,
  memoryNames,
  readLearned,
} from "../agents/learning";
import type { McpScope } from "../engines/adapter/mcp";
import { attempt, runPromise } from "../shared/errors";
import type { LocatedSkill } from "../skills/locate";
import {
  agentManagerFor,
  agentRoster,
  authorOf,
  botReference,
  chatSection,
  messagingLine,
  participantOf,
} from "./agent-service";
import { embedGuidance } from "./attachment-service";
import { makeEventProjector, type EventProjector } from "./event-projector";
import { generativeUi } from "./generative-ui";
import { type LiveRun, type RunHost, runFailure } from "./live-run";
import { chatContext } from "./prompt-assembler";

export interface AgentChat {
  readonly threadId: string;
  readonly bot: Bot;
  readonly account: ResolvedAgentAccount;
}

export function agentChatDirectory(dataDirectory: string, botId: string): string {
  return join(dataDirectory, "agent-chats", botId);
}

function chatInstructions(
  bot: Bot,
  others: ReadonlyArray<Bot>,
  missions: ReadonlyArray<Mission>,
  learning: string,
): string {
  return [
    `You are ${bot.name}, ${bot.title}. ${bot.description}`.trim(),
    "This is your own chat in Chef: one ongoing conversation between you and the user, outside any mission. Your messages answer the user directly, and the chat never ends, so earlier messages may be summarized.",
    agentRoster(bot, others, missions),
    messagingLine,
    "The user follows each mission in its own conversation, never here, so don't announce or repeat a mission's result in this chat. When a mission you started for another agent is done or fails, Chef starts a turn of yours with its outcome: do the follow-up work it calls for, such as starting the next mission or acting on a failure. You can't message the user in that turn. The latest outcome of each mission you own comes with the user's next message, so you can answer when they ask about it.",
    "You work in a folder of your own, outside every repository. You may read the Projects' repositories, but don't change them from this chat: work that changes a repository belongs in a mission. Start one with create_mission, owned by you or by the agent best suited to the work.",
    learning,
    bot.instructions.trim() ? `Your instructions:\n${bot.instructions.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export interface ChatSurroundings {
  readonly others: ReadonlyArray<Bot>;
  readonly projects: ReadonlyArray<Project>;
  readonly missions: ReadonlyArray<Mission>;
}

function chatContextLine(cwd: string, projects: ReadonlyArray<Project>): string {
  const listed = projects.map((project) =>
    [
      `- Project ${project.name} (id ${project.id})`,
      ...project.repositories.map(
        (repository) => `  - ${repository.name}: ${repository.repositoryPath}`,
      ),
    ].join("\n"),
  );

  return [
    `Agent chat context supplied by Chef: your working directory is your chat folder (${cwd}), not a Repository.`,
    listed.length
      ? `The Projects and their repositories, to read only:\n${listed.join("\n")}`
      : "Chef has no Projects yet.",
    "Ask for normal tool approvals when required.",
  ].join("\n");
}

export async function executeChatRun(
  host: RunHost,
  run: LiveRun,
  chat: AgentChat,
  surroundings: ChatSurroundings,
  prompt: string,
  request: MessageContext,
  skills: readonly LocatedSkill[],
  heading: string,
  outcomes = "",
): Promise<void> {
  const { bot, account } = chat;
  let projector: EventProjector | undefined;
  let folder: string | undefined;
  let learned: Learned | undefined;

  const recordLearned = async () => {
    if (folder === undefined || learned === undefined) return;
    const changes = learnedChanges(bot.id, learned, await readLearned(folder));

    learned = undefined;

    if (changes.length) await host.learn(run, { changes, instructions: null });
  };

  return runPromise(
    attempt(async () => {
      const directory = agentChatDirectory(host.dataDirectory, bot.id);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const cwd = await realpath(directory);

      folder = cwd;
      learned = await readLearned(cwd);
      const [memory, ownSkills, undone] = await Promise.all([
        memoryNames(cwd),
        agentSkillNames(cwd),
        host.database.undoneAgentChanges(bot.id),
      ]);

      const saved = await host.database.threadSession(run.threadId);
      const session = saved?.cwd === cwd ? saved : null;

      const attached = await host.prompts.attachedContext(
        { id: run.threadId, workspaces: [] },
        null,
        prompt,
        request,
        skills,
      );

      const protectedDirectories = surroundings.projects.flatMap((project) =>
        project.repositories.map((repository) => repository.repositoryPath),
      );

      const approve = host.approvals.permission(run, {
        scope: { cwd, workspaces: [] },
        protectedDirectories,
      });

      await host.emit(run, [{ type: "run-status", status: "running", message: null }]);

      const projection = makeEventProjector({
        messageId: randomUUID(),
        phase: "response",
        replyLimit: Number.POSITIVE_INFINITY,
        author: authorOf(botReference(bot)),
        emit: (events) => attempt(() => host.emit(run, events)),
        approve: (approval) => attempt(() => approve(approval)),
        ready: (token) =>
          attempt(() => host.database.setThreadSession(run.threadId, token.value, cwd)),
        checkpoint: (sessionId, checkpoint) =>
          attempt(() => host.database.setRunCheckpoint(run.id, sessionId, checkpoint)),
        end: (id, text) => attempt(() => host.endResponse(run, id, text)),
        coalescing: host.coalescing,
        silent: () => run.silent === true,
      });

      projector = projection;

      const mcp: McpScope = { type: "bot", bot: bot.id, servers: bot.mcpServers };
      const model = bot.model ?? account.defaultModel;
      const effort = bot.effort ?? (bot.model ? null : account.defaultEffort);
      const context = chatContextLine(cwd, surroundings.projects);
      const interfaces = generativeUi(threadGenerativeUi(await host.database.threadSettings()));
      const chat = session
        ? ""
        : chatContext(
            await host.prompts.chatLog(run.threadId),
            participantOf(botReference(bot)),
            run.id,
            true,
          );

      await host.runTurn(
        {
          harnessId: account.account.harnessId,
          runtime: account.runtime,
          environment: account.environment,
          model,
          effort,
          cwd,
          resume: session?.sessionId ?? null,
          resumeAt: session?.resumeAt ?? null,
          signal: run.controller.signal,
          mcp,
          credentials: host.credentials?.forAgent(bot.id),
          skills: bot.skills,
          agentManager: agentManagerFor(bot.skills, host.agentManager, bot.id),
          rules: host.rules(run, bot.id),
          agentSkills: agentSkillsFolder(cwd),
          missions: host.missions(run),
          messages: host.messages(run),
          subagents: host.agents.subagents(run, {
            account,
            model,
            effort,
            cwd,
            protectedDirectories,
            approvalScope: { cwd, workspaces: [] },
            context,
            mcp,
            skills: bot.skills,
          }),
          messaging: true,
          silent: () => run.silent === true,
          keep: {
            sessions: host.sessions,
            threadId: run.threadId,
            missionId: null,
            compacted: () => host.compacted(run),
          },
          instructions: [
            chatInstructions(
              bot,
              surroundings.others,
              surroundings.missions,
              learningGuide(cwd, memory, ownSkills, undone),
            ),
            interfaces?.instructions,
          ]
            .filter(Boolean)
            .join("\n\n"),
          interfaces: interfaces?.interfaces,
          standingContext: `${context}\n${embedGuidance}`,
          prompt:
            `${chatSection(chat, true)}${attached.section}\n\n${outcomes ? `${outcomes}\n\n` : ""}${heading}\n${prompt}`.trimStart(),
          userPrompt: prompt,
          spoken: request.spoken !== undefined,
          images: attached.images,
        },
        (engine) => {
          run.steering = { session: engine, projector: projection };

          return projection.run(engine);
        },
      );

      const reply = projection.reply();

      if (reply.started)
        await host.emit(run, [await host.endResponse(run, reply.messageId, reply.text)]);

      await recordLearned();
      await host.emit(run, [{ type: "run-status", status: "completed", message: null }]);
    }).pipe(
      Effect.catch((cause) =>
        attempt(async () => {
          const reply = projector?.reply();

          if (reply?.started)
            await host.emit(run, [await host.endResponse(run, reply.messageId, reply.text)]);

          await recordLearned().catch((cause: unknown) => host.callbacks.reportError(cause));
          await host.emit(run, [
            {
              type: "run-status",
              ...runFailure(
                run,
                () => host.closing(),
                cause,
                `${bot.name} stopped unexpectedly. Check authentication and try again.`,
              ),
            },
          ]);
        }),
      ),
    ),
  );
}
