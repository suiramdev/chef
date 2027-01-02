import { randomUUID } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import {
  allSkills,
  type Bot,
  botAvailableIn,
  mentionedRepositoryId,
  nameList,
  threadGenerativeUi,
  type MessageContext,
  type Project,
} from "@chef/domain";
import { Effect } from "effect";

import type { ResolvedAgentAccount } from "../agents/accounts";
import { sameName } from "../agents/agent-manager";
import {
  agentSkillNames,
  agentSkillsFolder,
  memoryNames,
  missionLearning,
} from "../agents/learning";
import { refuse } from "../agents/request";
import type { McpScope } from "../engines/adapter/mcp";
import type { BranchChoice } from "../missions/branches";
import { attempt, runPromise } from "../shared/errors";
import type { LocatedSkill } from "../skills/locate";
import { agentChatDirectory } from "./agent-chat-run";
import {
  agentManagerFor,
  type AgentStage,
  authorOf,
  botInstructions,
  botMcpScope,
  botReference,
  chatSection,
  mentionedAgentsLine,
  participantOf,
  defaultReference,
} from "./agent-service";
import type { ApprovalScope } from "./approvals/rules";
import { embedGuidance } from "./attachment-service";
import { autoEffortTurn, classifierUsage, watchTurn } from "./auto-effort-monitor";
import { autoEffortBand, resolveAutoEffort } from "./effort-resolver";
import { ThreadError } from "./errors";
import { makeEventProjector, type EventBody, type EventProjector } from "./event-projector";
import { generativeUi } from "./generative-ui";
import { type MissionRun, type RunHost, runFailure } from "./live-run";
import { type ChatLog, chatContext } from "./prompt-assembler";
import { prepareWorkspaces, workspacePaths } from "./run-workspaces";
import type { BranchName } from "./title-branch";
import { setUpWorktrees } from "./workspace-setup";

async function planEffort(
  host: Pick<RunHost, "emit">,
  run: MissionRun,
  agent: ResolvedAgentAccount,
  owner: Bot | null,
  model: string | null,
  prompt: string,
) {
  const ownerSettings = owner !== null && (owner.model !== null || owner.effort !== null);
  const accountModel = run.mission.model === null && (owner?.model ?? null) === null;
  // SAFETY: effort selection is a tri-state per level: an explicit Auto flag, an explicit level, or Default. Auto on the Mission wins; otherwise an explicit Mission level applies; otherwise Default defers to the account, which may itself be Auto or a fixed default effort, but only when the Mission also uses the account's default model.
  const planned = run.mission.effortAuto
    ? { auto: true, level: null }
    : run.mission.effort !== null
      ? { auto: false, level: run.mission.effort }
      : run.mission.model !== null
        ? { auto: false, level: null }
        : ownerSettings
          ? { auto: false, level: owner.effort }
          : agent.defaultEffortAuto
            ? { auto: true, level: null }
            : { auto: false, level: agent.defaultEffort };

  let effort = planned.level;

  const judging = { runtime: agent.runtime, model, prompt, ceiling: agent.autoEffortCeiling };

  const autoBand = planned.auto ? await autoEffortBand(judging) : [];

  if (planned.auto) {
    const resolved = await resolveAutoEffort({
      ...judging,
      signal: run.controller.signal,
      offered: autoBand,
    });

    // SAFETY: the applicable provider default is the account default effort only when the Mission also uses the account default model, mirroring the non-Auto resolution; otherwise fall straight to the engine default (null).
    const fallbackEffort = accountModel ? agent.defaultEffort : null;
    effort = resolved.level ?? fallbackEffort;

    const recorded: EventBody[] = [
      ...(resolved.usage ? [classifierUsage(resolved.usage)] : []),
      ...(resolved.level
        ? [
            {
              type: "effort-changed" as const,
              effort: resolved.level,
              previous: null,
              reason: "initial" as const,
            },
          ]
        : []),
    ];

    if (recorded.length > 0) await host.emit(run, recorded);
  }

  const autoTurn = planned.auto
    ? autoEffortTurn({
        offersControl: autoBand.length > 1,
        startsAt: effort,
        notStarted: "This turn hasn't started yet.",
        resolve: (progress, signal) => resolveAutoEffort({ ...judging, signal, progress }),
        emit: (events) => host.emit(run, events),
        signal: run.controller.signal,
      })
    : undefined;

  return { effort, autoTurn };
}

export async function executeRun(
  host: RunHost,
  run: MissionRun,
  project: Project | null,
  agent: ResolvedAgentAccount,
  prompt: string,
  request: MessageContext,
  skills: readonly LocatedSkill[],
  branches: ReadonlyMap<string, BranchChoice>,
  owner: Bot | null,
  { heading, userAuthored }: { readonly heading: string; readonly userAuthored: boolean },
): Promise<void> {
  const repositoryIds = [
    ...new Set(request.mentions.flatMap(({ target }) => mentionedRepositoryId(target) ?? [])),
  ];

  const messageId = randomUUID();
  let projector: EventProjector | undefined;
  let titling: Promise<BranchName | null> = Promise.resolve(null);

  return runPromise(
    attempt(async () => {
      const directory = join(host.dataDirectory, "conversations", run.mission.id);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const cwd = await realpath(directory);

      const session = await host.database.threadSession(run.threadId);

      await prepareWorkspaces(
        host,
        run,
        project,
        agent,
        { cwd, prompt, repositoryIds, resumed: Boolean(session), branches },
        (started) => {
          titling = started;
        },
      );

      await host.callbacks.snapshotChanged();
      const paths = await workspacePaths(run);

      const setupReport =
        run.mission.mode === "worktree"
          ? await setUpWorktrees(host, run, project, agent.environment)
          : "";

      const workingDirectory = session
        ? (session.cwd ?? cwd)
        : (run.mission.workspaces[0]?.workspacePath ?? cwd);

      if (workingDirectory !== cwd && !paths.includes(workingDirectory))
        throw new ThreadError(
          "This conversation's working directory is no longer one of its workspaces. Restore it before continuing.",
        );

      const current = run.mission.workspaces.find(
        (workspace) => workspace.workspacePath === workingDirectory,
      );

      const attached = await host.prompts.attachedContext(
        run.mission,
        project,
        prompt,
        request,
        skills,
      );

      const repositories = project?.repositories ?? [];
      const protectedDirectories =
        run.mission.mode === "worktree"
          ? repositories.map((repository) => repository.repositoryPath)
          : [];

      const approvalScope: ApprovalScope = {
        cwd: workingDirectory,
        workspaces: run.mission.workspaces.flatMap((workspace) => {
          const repository = repositories.find((item) => item.id === workspace.repositoryId);

          return repository
            ? [
                {
                  repositoryId: repository.id,
                  repositoryName: repository.name,
                  workspacePath: workspace.workspacePath,
                },
              ]
            : [];
        }),
      };

      const context = project
        ? `Project context supplied by Chef, the authoritative registry; never invent repository paths:\n${JSON.stringify({ projectId: project.id, projectName: project.name, mode: run.mission.mode, workingDirectory: { path: workingDirectory, repositoryId: current?.repositoryId ?? null }, repositories: project.repositories.map((repository) => ({ id: repository.id, name: repository.name, checkoutPath: repository.repositoryPath, workspacePath: run.mission.workspaces.find((workspace) => workspace.repositoryId === repository.id)?.workspacePath ?? null })) })}\nYour current working directory is ${current ? "the workspace of the Repository with id workingDirectory.repositoryId" : "a Chef thread directory, not a Repository"}; every other Repository is only at its listed workspacePath, so address it by that path. Only operate in the listed non-null workspace paths. In worktree mode never change a Repository's original checkout. Ask for normal tool approvals when required.`
        : `Mission context supplied by Chef: this Mission isn't attached to any Project, so it has no Repositories. Your current working directory is a Chef thread directory (${workingDirectory}), not a Repository. Ask for normal tool approvals when required.`;

      const { bots, missions } = await host.database.snapshot();
      const roster = bots.filter((bot) => botAvailableIn(bot, project?.id ?? null));
      const collaborators = userAuthored
        ? [
            ...new Set(
              request.mentions.flatMap(({ target }) =>
                target.type === "bot" ? [target.botId] : [],
              ),
            ),
          ].flatMap((botId) =>
            botId === owner?.id ? [] : (roster.find((bot) => bot.id === botId) ?? []),
          )
        : [];

      const self = owner === null ? defaultReference : botReference(owner);
      let chatLog: Promise<ChatLog> | undefined;
      const stage: AgentStage = {
        account: agent,
        cwd: workingDirectory,
        protectedDirectories,
        approvalScope,
        context,
        attached,
        prompt,
        roster,
        missions,
        chat: () => (chatLog ??= host.prompts.chatLog(run.threadId)),
      };

      await host.emit(run, [{ type: "run-status", status: "running", message: null }]);
      const replies = new Map<string, Promise<void>>();

      const model = run.mission.model ?? owner?.model ?? agent.defaultModel;
      const { effort, autoTurn } = await planEffort(host, run, agent, owner, model, prompt);

      const approve = host.approvals.permission(run, {
        scope: approvalScope,
        protectedDirectories,
      });

      const projection = makeEventProjector({
        messageId,
        phase: "response",
        replyLimit: Number.POSITIVE_INFINITY,
        author: owner === null ? undefined : authorOf(self),
        emit: (events) => attempt(() => host.emit(run, events)),
        approve: (approval) => attempt(() => approve(approval)),
        ready: (token) =>
          attempt(() =>
            host.database.setThreadSession(run.threadId, token.value, workingDirectory),
          ),
        checkpoint: (sessionId, checkpoint) =>
          attempt(() => host.database.setRunCheckpoint(run.id, sessionId, checkpoint)),
        end: (id, text) => attempt(() => host.endResponse(run, id, text)),
        coalescing: host.coalescing,
      });

      projector = projection;

      const mcp: McpScope = owner === null ? { type: "enabled" } : botMcpScope(owner);
      const ownerSkills = owner?.skills ?? allSkills;

      // SAFETY: read when the run starts, so a changed setting applies from the next prompt on.
      const interfaces = generativeUi(threadGenerativeUi(await host.database.threadSettings()));
      const ownerFolder =
        owner === null
          ? null
          : await realpath(agentChatDirectory(host.dataDirectory, owner.id)).catch(() => null);

      const learning =
        owner === null
          ? ""
          : missionLearning(
              ownerFolder === null
                ? null
                : {
                    chatDirectory: ownerFolder,
                    memory: await memoryNames(ownerFolder),
                    skills: await agentSkillNames(ownerFolder),
                  },
              await host.database.declinedRules(owner.id),
            );

      const instructions = [
        owner === null ? undefined : botInstructions(owner, roster, missions, learning),
        interfaces?.instructions,
      ]
        .filter(Boolean)
        .join("\n\n");

      const chat = chatContext(await stage.chat(), participantOf(self), run.id, !session, true);

      await host.runTurn(
        {
          harnessId: agent.account.harnessId,
          runtime: agent.runtime,
          environment: agent.environment,
          model,
          effort,
          cwd: workingDirectory,
          resume: session?.sessionId ?? null,
          resumeAt: session?.resumeAt ?? null,
          transcript: () => host.prompts.transcript(run.mission),
          signal: run.controller.signal,
          protectedDirectories,
          mcp,
          credentials: host.credentials?.forAgent(owner?.id ?? null),
          skills: ownerSkills,
          agentManager: agentManagerFor(ownerSkills, host.agentManager, owner?.id ?? null),
          ruleProposals: owner === null ? undefined : host.ruleProposals(run, owner.id),
          agentSkills: ownerFolder ? agentSkillsFolder(ownerFolder) : undefined,
          missions: host.missions(run),
          messages: host.messages(run),
          collaborators: {
            ask: async (name) => {
              const bot = collaborators.find((candidate) => sameName(candidate.name, name));

              if (!bot)
                return refuse(
                  collaborators.length
                    ? `The message you're answering doesn't mention ${name}. Ask one of: ${nameList(collaborators.map((candidate) => candidate.name))}.`
                    : "The message you're answering mentions no other agent.",
                );

              if (replies.has(bot.id)) return refuse(`You already asked ${bot.name} this turn.`);
              replies.set(bot.id, host.agents.collaborate(run, bot, owner, stage));

              return {
                text: `${bot.name} is reading the conversation. Its answer comes back to you here as a new message; end your turn instead of waiting.`,
                isError: false,
              };
            },
          },
          subagents: host.agents.subagents(run, {
            account: agent,
            model,
            effort,
            cwd: workingDirectory,
            protectedDirectories,
            approvalScope,
            context,
            mcp,
            skills: ownerSkills,
          }),
          messaging: true,
          keep: {
            sessions: host.sessions,
            threadId: run.threadId,
            missionId: run.mission.id,
            compacted: () => host.compacted(run),
          },
          // SAFETY: only the thread's root reply can show interfaces; an agent answering in a child run replies through its own session.
          instructions: instructions || undefined,
          interfaces: interfaces?.interfaces,
          effortControl: autoTurn?.control,
          standingContext: `${context}\n${embedGuidance}`,
          prompt:
            `${chatSection(chat, !session)}${collaborators.length ? `\n\n${mentionedAgentsLine(collaborators.map((bot) => bot.name))}` : ""}${attached.section}${setupReport}\n\n${heading}\n${prompt}`.trimStart(),
          userPrompt: prompt,
          spoken: request.spoken !== undefined,
          images: attached.images,
        },
        (session) => {
          if (!autoTurn) {
            run.steering = { session, projector: projection };
            host.steerable(run);

            return projection.run(session);
          }

          const turnMonitor = autoTurn.start(session);

          run.steering = { session, projector: projection, autoEffort: turnMonitor };
          host.steerable(run);

          return watchTurn(turnMonitor, session, projection.run);
        },
      );

      await Promise.allSettled(replies.values());
      await Promise.allSettled([...run.children.values()].map((child) => child.finished));
      const reply = projector?.reply();

      if (reply?.started)
        await host.emit(run, [await host.endResponse(run, reply.messageId, reply.text)]);

      await titling;
      await host.recordRuleProposal(run);
      await host.emit(run, [{ type: "run-status", status: "completed", message: null }]);
    }).pipe(
      Effect.catch((cause) =>
        attempt(async () => {
          await Promise.allSettled([...run.children.values()].map((child) => child.finished));
          await titling;
          const reply = projector?.reply();

          if (reply?.started)
            await host.emit(run, [await host.endResponse(run, reply.messageId, reply.text)]);

          await host.recordRuleProposal(run);
          await host.emit(run, [
            {
              type: "run-status",
              ...runFailure(
                run,
                () => host.closing(),
                cause,
                "The harness stopped unexpectedly. Check authentication and try again.",
              ),
            },
          ]);
        }),
      ),
    ),
  );
}
