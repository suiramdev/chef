import { randomUUID } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import {
  addressedAgents,
  allSkills,
  botAvailableIn,
  mentionedRepositoryId,
  type MessageContext,
  type Project,
} from "@chef/domain";
import { Effect } from "effect";

import type { ResolvedAgentAccount } from "../agents/accounts";
import type { McpScope } from "../engines/pi/mcp";
import { EngineRegistry } from "../engines/registry";
import type { BranchChoice } from "../missions/branches";
import { attempt, runPromise } from "../shared/errors";
import type { LocatedSkill } from "../skills/locate";
import {
  agentManagerFor,
  type AgentStage,
  botReference,
  chatSection,
  piChatNote,
  piReference,
} from "./agent-service";
import type { ApprovalScope } from "./approvals/rules";
import { autoEffortTurn, classifierUsage, watchTurn } from "./auto-effort-monitor";
import { autoEffortBand, resolveAutoEffort } from "./effort-resolver";
import { ThreadError } from "./errors";
import { makeEventProjector, type EventBody, type EventProjector } from "./event-projector";
import type { LiveRun, RunHost } from "./live-run";
import { prepareWorkspaces, workspacePaths } from "./run-workspaces";
import type { BranchName } from "./title-branch";

async function planEffort(
  host: Pick<RunHost, "emit">,
  run: LiveRun,
  agent: ResolvedAgentAccount,
  model: string | null,
  prompt: string,
) {
  // SAFETY: effort selection is a tri-state per level: an explicit Auto flag, an explicit level, or Default. Auto on the Mission wins; otherwise an explicit Mission level applies; otherwise Default defers to the account, which may itself be Auto or a fixed default effort, but only when the Mission also uses the account's default model.
  const planned = run.mission.effortAuto
    ? { auto: true, level: null }
    : run.mission.effort !== null
      ? { auto: false, level: run.mission.effort }
      : run.mission.model === null
        ? agent.defaultEffortAuto
          ? { auto: true, level: null }
          : { auto: false, level: agent.defaultEffort }
        : { auto: false, level: null };

  let effort = planned.level;

  const judging = { pi: agent.pi, model, prompt, ceiling: agent.autoEffortCeiling };

  const autoBand = planned.auto ? await autoEffortBand(judging) : [];

  if (planned.auto) {
    const resolved = await resolveAutoEffort({
      ...judging,
      signal: run.controller.signal,
      offered: autoBand,
    });

    // SAFETY: the applicable provider default is the account default effort only when the Mission also uses the account default model, mirroring the non-Auto resolution; otherwise fall straight to the engine default (null).
    const fallbackEffort = run.mission.model === null ? agent.defaultEffort : null;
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

  return { effort, autoBand, autoTurn };
}

export async function executeRun(
  host: RunHost,
  run: LiveRun,
  project: Project | null,
  agent: ResolvedAgentAccount,
  prompt: string,
  request: MessageContext,
  skills: readonly LocatedSkill[],
  branches: ReadonlyMap<string, BranchChoice>,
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

      const workingDirectory = session
        ? (session.cwd ?? cwd)
        : (run.mission.workspaces[0]?.workspacePath ?? cwd);

      if (workingDirectory !== cwd && !paths.includes(workingDirectory))
        throw new ThreadError(
          "This thread's working directory is no longer one of its workspaces. Restore it before continuing.",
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
        ? `Project context supplied by Chef (authoritative registry; never invent repository paths):\n${JSON.stringify({ projectId: project.id, projectName: project.name, mode: run.mission.mode, workingDirectory: { path: workingDirectory, repositoryId: current?.repositoryId ?? null }, repositories: project.repositories.map((repository) => ({ id: repository.id, name: repository.name, checkoutPath: repository.repositoryPath, workspacePath: run.mission.workspaces.find((workspace) => workspace.repositoryId === repository.id)?.workspacePath ?? null })), activeRepositoryIds: repositoryIds.length > 0 ? repositoryIds : run.mission.workspaces.map((workspace) => workspace.repositoryId) })}\nYour current working directory is ${current ? "the workspace of the Repository with id workingDirectory.repositoryId" : "a Chef thread directory, not a Repository"}; every other Repository is only at its listed workspacePath, so address it by that path. Only operate in the listed non-null workspace paths. In worktree mode never change a Repository's original checkout. Ask for normal tool approvals when required.`
        : `Mission context supplied by Chef: this Mission isn't attached to any Project, so it has no Repositories. Your current working directory is a Chef thread directory (${workingDirectory}), not a Repository. Ask for normal tool approvals when required.`;

      // SAFETY: a message goes to every agent among its recipients and mentions, each in a child run of its own, and to Pi when it is addressed or no available agent is; agents deleted or made unavailable since the message was checked are skipped.
      const { bots } = await host.database.snapshot();
      const roster = bots.filter((bot) => botAvailableIn(bot, project.id));
      const addressed = addressedAgents(request);
      const mentioned = addressed.botIds.flatMap(
        (botId) => roster.find((bot) => bot.id === botId) ?? [],
      );

      const piAnswers = addressed.pi || mentioned.length === 0;
      const stage: AgentStage = {
        account: agent,
        cwd: workingDirectory,
        protectedDirectories,
        approvalScope,
        context,
        attached,
        prompt,
        roster,
        addressed: [...(piAnswers ? [piReference] : []), ...mentioned.map(botReference)],
      };

      await host.emit(run, [{ type: "run-status", status: "running", message: null }]);
      const replies = mentioned.map((bot) => host.agents.reply(run, bot, stage));

      if (piAnswers) {
        const model = run.mission.model ?? agent.defaultModel;
        const { effort, autoBand, autoTurn } = await planEffort(host, run, agent, model, prompt);

        const approve = host.approvals.permission(run, {
          scope: approvalScope,
          protectedDirectories,
        });

        const projection = makeEventProjector({
          messageId,
          phase: "response",
          replyLimit: Number.POSITIVE_INFINITY,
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

        const delegable =
          EngineRegistry.find(agent.account.harnessId)?.capabilities.tools.delegation ?? false;

        // SAFETY: Pi is not a bot, so its runs reach every enabled MCP server; a bot's runs pass { type: "bot", servers: bot.mcpServers }, and children inherit whichever scope their parent had.
        const mcp: McpScope = { type: "enabled" };
        // SAFETY: likewise Pi loads every skill Chef has; a bot's runs load the skills it chose, and children inherit their parent's.
        const skills = allSkills;

        const chat = await host.prompts.chatContext(run.threadId, { type: "pi" }, run.id, !session);

        const others = mentioned.map((bot) => bot.name);

        await host.runTurn(
          {
            harnessId: agent.account.harnessId,
            pi: agent.pi,
            environment: agent.environment,
            model,
            effort,
            cwd: workingDirectory,
            resume: session?.sessionId ?? null,
            resumeAt: session?.resumeAt ?? null,
            signal: run.controller.signal,
            protectedDirectories,
            mcp,
            skills,
            agentManager: agentManagerFor(skills, host.agentManager),
            messaging: true,
            keep: { sessions: host.sessions, threadId: run.threadId, missionId: run.mission.id },
            effortControl: autoTurn?.control,
            delegate: delegable
              ? host.delegations.delegation(run, {
                  pi: agent.pi,
                  environment: agent.environment,
                  model,
                  effort,
                  cwd: workingDirectory,
                  approvalScope,
                  protectedDirectories,
                  mcp,
                  skills,
                  context,
                  auto: autoTurn
                    ? {
                        levels: autoBand,
                        ceiling: agent.autoEffortCeiling,
                        current: autoTurn.current,
                      }
                    : undefined,
                })
              : undefined,
            agents: delegable ? host.agents.consultant(run, run, piReference, stage) : undefined,
            prompt: `${context}\n${delegable ? "To hand a self-contained mission to a supervised child run, use only Chef's delegate tool.\n" : ""}${delegable ? piChatNote(roster) : ""}To show the user a local image, such as a screenshot you captured, embed it in a message as Markdown with its absolute path, for example ![Settings page](/tmp/settings.png); Chef displays it inline.${chatSection(chat, !session)}${others.length ? `\n\nThe user also addressed this message to ${others.join(", ")}, who answer it separately in the chat.` : ""}${attached.section}\n\nUser prompt:\n${prompt}`,
            userPrompt: prompt,
            images: attached.images,
          },
          (session) => {
            if (!autoTurn) {
              run.steering = { session, projector: projection };

              return projection.run(session);
            }

            const turnMonitor = autoTurn.start(session);

            run.steering = { session, projector: projection, autoEffort: turnMonitor };

            return watchTurn(turnMonitor, session, projection.run);
          },
        );
      }

      await Promise.allSettled(replies);
      await Promise.allSettled([...run.children.values()].map((child) => child.finished));
      const reply = projector?.reply();

      if (reply?.started)
        await host.emit(run, [await host.endResponse(run, reply.messageId, reply.text)]);

      await titling;
      await host.emit(run, [{ type: "run-status", status: "completed", message: null }]);
    }).pipe(
      Effect.catch((cause) =>
        attempt(async () => {
          await Promise.allSettled([...run.children.values()].map((child) => child.finished));
          await titling;
          const reply = projector?.reply();

          await host.emit(run, [
            ...(reply?.started ? [await host.endResponse(run, reply.messageId, reply.text)] : []),
            {
              type: "run-status",
              status: run.controller.signal.aborted
                ? host.closing()
                  ? "interrupted"
                  : "cancelled"
                : "failed",
              message: (cause instanceof Error
                ? cause.message
                : "The harness stopped unexpectedly. Check authentication and try again."
              ).slice(0, 4096),
            },
          ]);
        }),
      ),
    ),
  );
}
