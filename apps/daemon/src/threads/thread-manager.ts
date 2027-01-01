import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import {
  AgentChangeConflict,
  type Database,
  type RecordedEvent,
  type RuleProposal,
  ThreadForkError,
  type ThreadRunContext,
} from "@chef/database";
import {
  type AgentChange,
  type AgentMemoryFile,
  type Author,
  type Bot,
  botAvailableIn,
  defaultMissionName,
  defaultAgentName,
  type ThreadStatus,
  type MessageAttachment,
  messageContext,
  type MessageReaction,
  type Project,
  type Mission,
  type AgentChatActivity,
  type MissionActivity,
  type WaitingApproval,
  type MissionOrigin,
  nameList,
  type PendingHandOff,
  projectApprovalMode,
  projectMissionMode,
  type ProjectModel,
  pullRequestWakeUpBatch,
  reactionRun,
  threadApprovalMode,
} from "@chef/domain";
import type {
  MessageDelivery,
  ReactToMessageCommand,
  RemoveReactionCommand,
  SendAgentMessageCommand,
  SendMessageCommand,
  StartMissionCommand,
} from "@chef/protocol";
import type { MessageSend } from "@usechef/plugin-sdk/daemon";

import {
  AgentAccountError,
  AgentAccountManager,
  type ResolvedAgentAccount,
} from "../agents/accounts";
import { sameName } from "../agents/agent-manager";
import type { CredentialAnswer, CredentialVault } from "../agents/credentials";
import {
  deleteMemory,
  listMemory,
  ruleAddition,
  ruleChange,
  saveMemory,
  undoFileChange,
  withoutRule,
} from "../agents/learning";
import type { LiveSessions } from "../agents/live-sessions";
import type { AgentImage, AgentMissionRequest, AgentModelRequest } from "../agents/request";
import { runEngineTurn } from "../agents/run";
import { unsupportedEngineOption, type RequestedEngineOptions } from "../engines/options";
import { EngineRegistry } from "../engines/registry";
import { readForgeItem } from "../forge/items";
import { makeGenerate } from "../generation/generation";
import { assertBranchAvailable, type BranchChoice } from "../missions/branches";
import { forkWorkspaces } from "../missions/fork";
import { type CheckedInput, runOperation } from "../plugins/operations";
import { type AgentChat, agentChatDirectory } from "./agent-chat-run";
import { AgentMessenger } from "./agent-messages";
import { authorOf, botReference } from "./agent-service";
import type { ApprovalAsk } from "./approvals/approval-broker";
import { AttachmentService } from "./attachment-service";
import { ThreadError } from "./errors";
import type { Coalescing } from "./event-projector";
import { decodeHeldRequest, encodeHeldRequest, type MessageCommand } from "./held-request";
import { keptMentions } from "./kept-mentions";
import type { LiveRun, ThreadCallbacks } from "./live-run";
import { chosenModel, type MissionModel, offeredProjectModel } from "./mission-model";
import {
  chefAuthor,
  MissionReports,
  reportDetail,
  reportedMissions,
  outcomesPrompt,
  reportsPrompt,
  type ReportTiming,
  waitingDetail,
} from "./mission-reports";
import { chatMessages, PromptAssembler } from "./prompt-assembler";
import { reactionPrompt } from "./reactions";
import {
  type MissionStarter,
  type OwnerCaller,
  type OwnerChanged,
  type OwnerRequest,
  RunService,
  type SettledRun,
} from "./run-service";

const proposalAnswered = "This proposal was already answered.";

const alreadyReacted = "You already reacted to this message with this emoji.";

// SAFETY: a Mission whose Project is gone has no scope; a Mission outside any Project has a null one.
function scopeOf(
  snapshot: Pick<Awaited<ReturnType<Database["snapshot"]>>, "missions" | "projects">,
  missionId: string,
): { mission: Mission; project: Project | null } | undefined {
  const mission = snapshot.missions.find((item) => item.id === missionId);
  const project =
    mission?.projectId === null
      ? null
      : snapshot.projects.find((item) => item.id === mission?.projectId);

  return mission && project !== undefined ? { mission, project } : undefined;
}

function assertEngineOptions(
  account: ResolvedAgentAccount["account"],
  options: RequestedEngineOptions,
): void {
  const driver = EngineRegistry.find(account.harnessId);
  const unsupported = driver ? unsupportedEngineOption(driver, options) : null;

  if (unsupported) throw unsupported;
}

function accountOf(
  snapshot: Pick<Awaited<ReturnType<Database["snapshot"]>>, "agentAccounts">,
  bot: Bot | undefined,
): string {
  const accountId =
    bot?.agentAccountId ??
    snapshot.agentAccounts.find((account) => account.harnessId === bot?.harnessId)?.id;

  if (!bot || !accountId)
    throw new ThreadError(
      `${bot?.name ?? "This agent"}'s agent account is unavailable.`,
      "account",
    );

  return accountId;
}

const interruptedDetail =
  "Chef stopped while the mission was working, so its turn was interrupted. It resumes only when someone sends the mission a message.";

const reportKinds: Partial<Record<ThreadStatus, "done" | "failed">> = {
  completed: "done",
  failed: "failed",
  interrupted: "failed",
};

const you: Author = { type: "person", personId: null, name: null };

const wakeUpPromptLimit = 48_000;

function handOffPrompt(owner: Bot, { author, from, note }: PendingHandOff): string {
  const took = author.type === "bot" && author.botId === owner.id;
  const handedBy = author.type === "bot" ? author.name : author.type === "pi" ? "Pi" : "The user";

  return [
    `${took ? `You took over this mission${from ? ` from ${from.name}` : ""}, as the user asked.` : `${handedBy} handed this mission to you.`} You own it now: you answer in its conversation and carry on its work in the same workspaces.`,
    `${took ? "Your note" : `${handedBy}'s note`} on where the work stands:\n\n${note}`,
    "Read the conversation so far and check the workspaces before you go on, since part of the work may already be done.",
  ].join("\n\n");
}

function availableTo(bot: Bot, mission: Mission): Bot {
  if (!botAvailableIn(bot, mission.projectId))
    throw new ThreadError(
      `${bot.name} isn't available ${mission.projectId === null ? "outside Projects" : "in this mission's Project"}.`,
    );

  return bot;
}

type StartOrigin = {
  readonly parentMissionId?: string | null;
  readonly author?: Author;
  readonly startedFrom?: MissionOrigin | null;
  readonly approvalFromProject?: boolean;
};

const emptyChat = { threadId: null, events: [], cursor: 0, watermark: 0, more: false } as const;

function assertWritable(mission: Pick<Mission, "archivedAt">): void {
  if (mission.archivedAt !== null)
    throw new ThreadError("This mission is archived, so it's read-only. Unarchive it to continue.");
}

export class ThreadManager {
  private readonly attachments: AttachmentService;
  private readonly runs: RunService;
  private readonly prompts: PromptAssembler;
  private readonly messenger: AgentMessenger;
  private readonly releasing = new Map<string, Promise<void>>();
  private readonly reacting = new Set<string>();
  private readonly reports: MissionReports;
  private readonly reporting = new Set<Promise<void>>();

  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly callbacks: ThreadCallbacks,
    options: {
      readonly coalescing?: Coalescing;
      readonly sessions?: LiveSessions;
      readonly credentials?: CredentialVault;
      readonly reportTiming?: ReportTiming;
    } = {},
  ) {
    this.reports = new MissionReports(
      database,
      (botId) => void this.reportsDue(botId),
      options.reportTiming,
    );

    this.attachments = new AttachmentService(database, dataDirectory);
    this.prompts = new PromptAssembler(database, dataDirectory, readForgeItem);
    this.messenger = new AgentMessenger({
      database,
      prompts: this.prompts,
      callbacks,
      release: (threadId) => this.release(threadId),
      busy: (threadId) => this.runs.busy(threadId),
      closing: () => this.runs.closing,
    });

    this.runs = new RunService({
      database,
      dataDirectory,
      callbacks,
      generate: makeGenerate(database),
      attachments: this.attachments,
      prompts: this.prompts,
      runTurn: runEngineTurn,
      sessions: options.sessions,
      credentials: options.credentials,
      coalescing: options.coalescing,
      settled: (run) => this.settled(run),
      waiting: {
        after: this.reports.timing.waitingMs,
        report: (run, approvalId, ask) => this.waitingReport(run, approvalId, ask),
      },
      startMission: (from, request) => this.startFrom(from, request),
      changeOwner: (caller, request) => this.agentChangesOwner(caller, request),
      deliverable: (threadId) => this.release(threadId),
      agentMessages: this.messenger,
    });
  }

  async start(command: StartMissionCommand, origin: StartOrigin = {}): Promise<Mission> {
    const { type: _type, draftId: _draftId, ...asked } = command;
    const approvalMode = origin.startedFrom ? null : await this.approvalOf(command.projectId);
    const requested = approvalMode === null ? asked : { ...asked, approvalMode };
    let started = false;

    try {
      return await runOperation(
        "mission.start",
        { ...requested, startedBy: origin.startedFrom ?? { type: "user" } },
        async (input) => {
          const mission = await this.startNow(input, {
            ...origin,
            approvalFromProject: origin.approvalFromProject ?? approvalMode !== null,
          });

          started = true;

          return mission;
        },
        ({ id, projectId, name }) => ({ id, projectId, name }),
      );
    } catch (cause) {
      if (started) await this.callbacks.snapshotChanged();

      throw cause;
    }
  }

  private async approvalOf(projectId: string | null) {
    if (projectId === null) return null;

    return projectApprovalMode(
      (await this.database.snapshot()).projects.find((item) => item.id === projectId),
    );
  }

  private async startNow(
    command: CheckedInput<"mission.start">,
    {
      parentMissionId = null,
      author,
      startedFrom = null,
      approvalFromProject = false,
    }: StartOrigin,
  ): Promise<Mission> {
    const snapshot = await this.database.snapshot();
    const project =
      command.projectId === null
        ? null
        : snapshot.projects.find((item) => item.id === command.projectId);

    if (project === undefined) throw new ThreadError("This Project no longer exists.", "project");
    const repositories = project?.repositories ?? [];
    const ownerBotId = command.ownerBotId ?? null;
    const owner = ownerBotId === null ? null : snapshot.bots.find((bot) => bot.id === ownerBotId);

    if (owner === undefined || owner?.archivedAt)
      throw new ThreadError("This agent no longer exists. Choose another and try again.");

    if (owner && !botAvailableIn(owner, project?.id ?? null))
      throw new ThreadError(
        `${owner.name} isn't available ${project ? "in this Project" : "outside Projects"}.`,
        "project",
      );

    const agent = await this.accounts.resolve(command.agentAccountId);

    assertEngineOptions(agent.account, { effort: command.effort });

    const createdAt = new Date().toISOString();
    const mission: Mission = {
      id: randomUUID(),
      projectId: project?.id ?? null,
      name: defaultMissionName,
      mode: command.mode,
      harnessId: agent.account.harnessId,
      agentAccountId: agent.account.id,
      model: command.model,
      effort: command.effort,
      effortAuto: command.effortAuto ?? false,
      approvalMode: command.approvalMode,
      approvalFromProject,
      workspaces: [],
      lastActivityAt: createdAt,
      lastReadAt: createdAt,
      archivedAt: null,
      parentMissionId,
      ownerBotId,
      startedFrom,
    };

    const requested = [
      ...(command.baseBranches ?? []).map((item) => ({
        ...item,
        kind: "base" as const,
      })),
      ...(command.existingBranches ?? []).map((item) => ({
        ...item,
        kind: "existing" as const,
      })),
    ];

    const branches = new Map<string, BranchChoice>(
      requested.map(({ repositoryId, kind, branch }) => [repositoryId, { kind, branch }] as const),
    );

    if (
      branches.size !== requested.length ||
      [...branches.keys()].some(
        (repositoryId) => !repositories.some((item) => item.id === repositoryId),
      )
    )
      throw new ThreadError("Choose one branch per Repository of this Project.", "repository");

    if (command.mode !== "worktree" && (command.existingBranches ?? []).length > 0)
      throw new ThreadError("Existing branches open in a new worktree.", "repository");

    for (const { repositoryId, branch } of command.existingBranches ?? [])
      await assertBranchAvailable(
        repositories.find((item) => item.id === repositoryId)!.repositoryPath,
        branch,
        AbortSignal.timeout(10000),
      );

    if (startedFrom === null) await this.messenger.userSpoke(author, ownerBotId);

    await this.runs.reserve(
      mission,
      project,
      agent,
      command.prompt,
      command.context,
      true,
      branches,
      { author },
    );

    return mission;
  }

  // SAFETY: an agent starts a Mission through the same path as the user; from a Mission it takes its parent's agent account and settings, in a worktree, from an agent chat the owner agent's, then its Project's, then the account defaults. The snapshot broadcast is what start-mission sends after it.
  private async startFrom(
    from: MissionStarter,
    { prompt, projectId, subMission, owner, ...requested }: AgentMissionRequest,
  ): Promise<Mission> {
    const snapshot = await this.database.snapshot();
    const parent = from.type === "mission" ? from.mission : null;
    const caller =
      from.type === "agent-chat" ? snapshot.bots.find((bot) => bot.id === from.botId) : undefined;

    if (from.type === "agent-chat" && !caller)
      throw new ThreadError("This agent no longer exists.");

    const parentAccountId = parent?.agentAccountId ?? null;

    if (parent && parentAccountId === null)
      throw new ThreadError("This Mission's agent account is unavailable.", "account");

    if (projectId === undefined && !parent)
      throw new ThreadError(
        "Choose the Project to run the Mission in: pass its projectId, or null to start it without a Project.",
        "project",
      );

    const target = projectId === undefined ? (parent?.projectId ?? null) : projectId;

    const project = snapshot.projects.find((item) => item.id === target);

    if (target !== null && !project)
      throw new ThreadError(`There is no Project with id ${target}.`, "project");

    const ownerBot =
      owner === undefined
        ? (snapshot.bots.find((bot) => bot.id === (parent ? parent.ownerBotId : caller?.id)) ??
          null)
        : owner === null
          ? null
          : this.namedOwner(snapshot.bots, owner);

    const saved =
      parent || requested.model !== undefined || (ownerBot?.model ?? null) !== null
        ? null
        : await this.projectModel(project?.missionDefaults?.model ?? null, ownerBot);

    const projectApproval = projectApprovalMode(project);

    const inherited =
      parent && parentAccountId !== null
        ? {
            agentAccountId: parentAccountId,
            model: parent.model,
            effort: parent.effort,
            effortAuto: parent.effortAuto ?? false,
            approvalMode: parent.approvalMode,
          }
        : {
            agentAccountId: accountOf(snapshot, ownerBot ?? caller),
            model: null,
            effort: null,
            effortAuto: false,
            ...saved,
            approvalMode:
              ownerBot?.approvalMode === "ask"
                ? ("ask" as const)
                : (projectApproval ?? threadApprovalMode(await this.database.threadSettings())),
          };

    const settings = { ...inherited, ...(await this.chosenModel(inherited, ownerBot, requested)) };

    const mission = await this.start(
      {
        type: "start-mission",
        projectId: target,
        ...settings,
        mode: parent ? "worktree" : projectMissionMode(project),
        prompt,
        context: { mentions: [], attachmentIds: [] },
        ownerBotId: ownerBot?.id ?? null,
      },
      {
        parentMissionId: parent && subMission ? parent.id : null,
        startedFrom:
          from.type === "mission"
            ? { type: "mission", missionId: from.mission.id }
            : { type: "agent-chat", botId: from.botId },
        approvalFromProject: parent
          ? (parent.approvalFromProject ?? false)
          : projectApproval !== null,
      },
    );

    await this.callbacks.snapshotChanged();

    return mission;
  }

  private async projectModel(saved: ProjectModel | null, owner: Bot | null) {
    if (saved === null) return null;

    const account = await this.accounts.resolve(saved.agentAccountId).catch((cause: unknown) => {
      if (cause instanceof AgentAccountError) return null;

      throw cause;
    });

    if (!account) return null;

    const { models } = await this.database.agentAccountSettings(saved.agentAccountId);
    const own = saved.effort === null && !saved.effortAuto ? (owner?.effort ?? null) : null;
    const model = await offeredProjectModel(
      account,
      own ? { ...saved, effort: own } : saved,
      models,
    );

    return model && { agentAccountId: saved.agentAccountId, ...model };
  }

  private async chosenModel(
    base: Pick<Mission, "model"> & { readonly agentAccountId: string },
    owner: Bot | null,
    requested: AgentModelRequest,
  ) {
    if (requested.model === undefined && requested.effort === undefined) return undefined;

    const account = await this.accounts.resolve(base.agentAccountId).catch((cause: unknown) => {
      throw cause instanceof AgentAccountError ? new ThreadError(cause.message, "account") : cause;
    });

    return chosenModel(account, requested, base, owner?.model ?? account.defaultModel);
  }

  private namedOwner(bots: ReadonlyArray<Bot>, name: string): Bot {
    const named = bots.find((bot) => sameName(bot.name, name));

    if (named) return named;

    throw new ThreadError(
      `There is no agent named ${name}. Choose one of: ${bots.length ? nameList(bots.map((bot) => bot.name)) : "no agents yet"}, or null for no agent.`,
    );
  }

  async handOff(
    { missionId, ownerBotId }: { missionId: string; ownerBotId: string | null },
    author: Author = you,
  ): Promise<void> {
    if (this.runs.closing) throw new ThreadError("The local service is shutting down.");
    const snapshot = await this.database.snapshot();
    const mission = snapshot.missions.find((item) => item.id === missionId);

    if (!mission) throw new ThreadError("This Mission no longer exists.");
    if (mission.ownerBotId === ownerBotId) return;

    const owner = ownerBotId === null ? null : snapshot.bots.find((bot) => bot.id === ownerBotId);

    if (owner === undefined)
      throw new ThreadError("This agent no longer exists. Choose another and try again.");

    await this.changeOwner(mission, owner && availableTo(owner, mission), author, null);
  }

  private async agentChangesOwner(
    caller: OwnerCaller,
    request: OwnerRequest,
  ): Promise<OwnerChanged> {
    const snapshot = await this.database.snapshot();
    const mission = this.namedMission(snapshot.missions, request.mission ?? caller.missionId);
    const self = snapshot.bots.find((bot) => bot.id === caller.botId);
    const owner = snapshot.bots.find((bot) => bot.id === mission.ownerBotId);
    const here = caller.missionId === mission.id;

    if (request.type === "take-over") {
      if (!self)
        throw new ThreadError(
          "Only an agent can take over a mission, and you answer here as plain Pi.",
        );

      if (owner?.id === self.id) throw new ThreadError("You already own this mission.");

      await this.changeOwner(
        mission,
        availableTo(self, mission),
        authorOf(botReference(self)),
        request.note,
      );

      return {
        here,
        text: `You own "${mission.name}" now${owner ? `, instead of ${owner.name}` : ""}. Your turn in it starts with your note ${this.runs.busy(mission.id) ? "once its current run ends" : "now"}; do the work there, not here.`,
      };
    }

    const allowed = self ? owner?.id === self.id : !owner && here;

    if (!allowed)
      throw new ThreadError(
        owner
          ? `Only ${owner.name}, who owns this mission, can hand it off.`
          : "This mission has no agent, so only Pi answering in it can hand it off. If the user asked you to take it over, use take_over_mission.",
      );

    const target = this.namedOwner(snapshot.bots, request.agent);

    if (target.id === self?.id) throw new ThreadError("You already own this mission.");

    const available = availableTo(target, mission);

    if (!mission.agentAccountId && (request.model !== undefined || request.effort !== undefined))
      throw new ThreadError("This Mission's agent account is unavailable.", "account");

    const settings = mission.agentAccountId
      ? await this.chosenModel(
          { model: mission.model, agentAccountId: mission.agentAccountId },
          target,
          request,
        )
      : undefined;

    await this.changeOwner(
      mission,
      available,
      self ? authorOf(botReference(self)) : { type: "pi" },
      request.note,
      settings,
    );

    const busy = this.runs.busy(mission.id);

    const runs = settings
      ? [
          settings.model === null ? null : `on ${settings.model}`,
          settings.effortAuto
            ? "at auto effort"
            : settings.effort && `at ${settings.effort} effort`,
        ].filter((part) => part !== null)
      : [];

    return {
      here,
      text: `${target.name} owns "${mission.name}" now and ${busy ? "takes over with your note once the mission's current run ends" : "has started on it with your note"}.${runs.length ? ` It runs ${runs.join(" ")} from now on.` : ""}${here ? " Your turn ends here." : ""}`,
    };
  }

  private namedMission(missions: ReadonlyArray<Mission>, reference: string | null): Mission {
    if (reference === null) throw new ThreadError("Name the mission, by its id or exact name.");

    const byId = missions.find((mission) => mission.id === reference);

    if (byId) return byId;

    const named = missions.filter(
      (mission) => mission.archivedAt === null && sameName(mission.name, reference),
    );

    if (named.length === 1) return named[0]!;

    throw new ThreadError(
      named.length === 0
        ? `There is no mission with the id or name ${reference}.`
        : `Several missions are named ${reference}. Name one by its id: ${nameList(named.map((mission) => mission.id))}.`,
    );
  }

  private async changeOwner(
    mission: Mission,
    owner: Bot | null,
    author: Author,
    note: string | null,
    settings?: MissionModel,
  ): Promise<void> {
    assertWritable(mission);

    if (!mission.harnessId)
      throw new ThreadError(
        "This historical Mission contains terminal Sessions, not an agent conversation, so no agent can own it.",
      );

    const recorded = await this.database.changeMissionOwner({
      missionId: mission.id,
      from: mission.ownerBotId,
      to: owner?.id ?? null,
      author,
      note,
      handOff: owner !== null && note !== null,
      settings,
    });

    if (!recorded)
      throw new ThreadError(
        "This mission's owner changed in the meantime. Check who owns it now and try again.",
      );

    for (const { threadId, event } of recorded) this.callbacks.publish(event, threadId);
    await this.callbacks.snapshotChanged();
    await this.handOver(mission.id);
  }

  private async handOver(missionId: string): Promise<void> {
    if (this.runs.closing || this.runs.busy(missionId)) return;

    try {
      const pending = await this.database.pendingHandOff(missionId);

      if (!pending) return;

      await this.runs.claim(missionId, async () => {
        const snapshot = await this.database.snapshot();
        const scope = scopeOf(snapshot, missionId);

        if (!scope) throw new ThreadError("This Mission no longer exists.");
        const { mission, project } = scope;
        const owner = snapshot.bots.find((bot) => bot.id === mission.ownerBotId);

        if (!owner) throw new ThreadError("The agent this mission was handed to no longer exists.");
        if (!mission.agentAccountId)
          throw new ThreadError("This Mission's agent account is unavailable.", "account");

        await this.runs.reserve(
          mission,
          project,
          await this.accounts.resolve(mission.agentAccountId),
          handOffPrompt(owner, pending),
          { mentions: [], attachmentIds: [] },
          false,
          new Map(),
          { author: pending.author, handsOff: true },
        );

        await this.callbacks.snapshotChanged();
      });
    } catch (cause) {
      if (this.runs.busy(missionId) || this.runs.closing) return;
      this.callbacks.reportError(cause);
      await this.handOffFailed(missionId, cause).catch((failure) =>
        this.callbacks.reportError(failure),
      );
    }
  }

  private async handOffFailed(missionId: string, cause: unknown): Promise<void> {
    const { missions, bots } = await this.database.snapshot();
    const ownerBotId = missions.find((mission) => mission.id === missionId)?.ownerBotId;
    const name = bots.find((bot) => bot.id === ownerBotId)?.name ?? "The new agent";
    const reason = cause instanceof Error ? cause.message : "Chef couldn't start its turn.";
    const message = `${name} couldn't start after the hand-off: ${reason}`.slice(0, 4096);

    await this.turnFailed(await this.database.failHandOff(missionId, message), message);
  }

  private async collaborationFailed(
    heldId: string,
    { missionId, author }: { missionId: string; author?: Author },
    cause: unknown,
  ): Promise<void> {
    const { missions, bots } = await this.database.snapshot();
    const ownerBotId = missions.find((mission) => mission.id === missionId)?.ownerBotId;
    const name = bots.find((bot) => bot.id === ownerBotId)?.name ?? defaultAgentName;
    const answerer = author?.type === "bot" ? `${author.name}'s` : "the mentioned agent's";
    const reason = cause instanceof Error ? cause.message : "Chef couldn't start its turn.";
    const message = `${name} couldn't continue after ${answerer} answer: ${reason}`.slice(0, 4096);

    await this.turnFailed(await this.database.failCollaboration(heldId, message), message);
  }

  private async turnFailed(failed: RecordedEvent | null, message: string): Promise<void> {
    if (!failed) return;
    this.callbacks.publish(failed.event, failed.threadId);
    await this.callbacks.snapshotChanged();
    await this.reports.report({
      missionId: failed.threadId,
      source: failed.event.runId,
      kind: "failed",
      detail: reportDetail(message),
    });
  }

  async send(command: SendMessageCommand, author?: Author): Promise<MessageDelivery> {
    return this.sending(
      { type: "mission", missionId: command.missionId },
      command,
      author,
      (changed) => this.sendNow(changed, author),
    );
  }

  async sendToAgent(
    command: SendAgentMessageCommand,
    author?: Author,
  ): Promise<{ threadId: string; delivery: MessageDelivery }> {
    return this.sending({ type: "agent", agentId: command.botId }, command, author, (changed) =>
      this.sendToAgentNow(changed, author),
    );
  }

  async react(command: ReactToMessageCommand): Promise<MessageDelivery> {
    const { messageId, emoji } = command;
    const reaction = { messageId, emoji };
    const threadId = await this.target(command.missionId, command.threadId);
    const key = `${threadId}:${messageId}:${emoji}`;

    if (this.reacting.has(key)) throw new ThreadError(alreadyReacted);
    this.reacting.add(key);

    try {
      const events = await this.prompts.replay(threadId);

      if (
        reactionRun(events, reaction) !== null ||
        (await this.heldReactions(threadId, reaction)).length > 0
      )
        throw new ThreadError(alreadyReacted);

      const { messages } = chatMessages(events);
      const context = { mentions: [], attachmentIds: [], reaction };

      if (command.missionId === null) {
        const botId = (await this.database.thread(threadId))?.botId;

        if (!botId) throw new ThreadError("This agent chat no longer exists.");

        const { delivery } = await this.sendToAgent({
          type: "send-agent-message",
          botId,
          prompt: reactionPrompt(messages, reaction, botId),
          context,
        });

        return delivery;
      }

      const mission = this.namedMission(
        (await this.database.snapshot()).missions,
        command.missionId,
      );

      return await this.send({
        type: "send-message",
        missionId: mission.id,
        threadId,
        prompt: reactionPrompt(messages, reaction, mission.ownerBotId),
        model: mission.model,
        effort: mission.effort,
        effortAuto: mission.effortAuto,
        approvalMode: threadApprovalMode(await this.database.threadSettings()),
        context,
      });
    } finally {
      this.reacting.delete(key);
    }
  }

  async removeReaction(command: RemoveReactionCommand): Promise<void> {
    const { missionId, messageId, emoji } = command;
    const reaction = { messageId, emoji };
    const threadId = await this.target(missionId, command.threadId);

    if (missionId !== null)
      assertWritable(this.namedMission((await this.database.snapshot()).missions, missionId));

    let released = false;

    for (const id of await this.heldReactions(threadId, reaction))
      released = (await this.database.releaseHeldMessage(id)) || released;

    if (released) await this.callbacks.snapshotChanged();

    const runId = reactionRun(await this.prompts.replay(threadId), reaction);

    if (runId !== null)
      this.callbacks.publish(
        await this.database.removeReaction(missionId, threadId, runId, reaction),
        threadId,
      );
  }

  private async heldReactions(
    threadId: string,
    { messageId, emoji }: MessageReaction,
  ): Promise<string[]> {
    return (await this.database.snapshot()).heldMessages.flatMap(
      ({ id, threadId: held, context }) =>
        held === threadId &&
        context.reaction?.messageId === messageId &&
        context.reaction.emoji === emoji
          ? [id]
          : [],
    );
  }

  private sending<Message extends MessageCommand, Sent>(
    to: MessageSend["to"],
    command: Message,
    author: Author | undefined,
    send: (command: Message) => Promise<Sent>,
  ): Promise<Sent> {
    const { prompt, context } = command;

    return runOperation(
      "message.send",
      {
        to,
        sentBy:
          author?.type === "bot"
            ? { type: "agent", agentId: author.botId, missionId: null }
            : { type: "user" },
        text: prompt,
      },
      ({ text }) =>
        send({
          ...command,
          prompt: text,
          context: { ...context, mentions: keptMentions(context.mentions, prompt, text) },
        }),
      () => undefined,
    );
  }

  private async sendNow(command: SendMessageCommand, author?: Author): Promise<MessageDelivery> {
    const mission = (await this.database.snapshot()).missions.find(
      (item) => item.id === command.missionId,
    );

    if (mission) assertWritable(mission);
    await this.messenger.userSpoke(author, mission?.ownerBotId ?? null);

    if (
      (author === undefined || author.type === "person") &&
      (await this.database.resetPullRequestWakeUps(command.missionId))
    )
      await this.callbacks.snapshotChanged();

    return this.dispatch(
      { threadId: command.threadId ?? command.missionId, missionId: command.missionId },
      command,
      author,
    );
  }

  private async sendToAgentNow(
    command: SendAgentMessageCommand,
    author?: Author,
  ): Promise<{ threadId: string; delivery: MessageDelivery }> {
    if (this.runs.closing) throw new ThreadError("The local service is shutting down.");
    const { bot } = await this.chatAgent(command.botId);
    const existing = await this.database.agentChat(bot.id);
    const threadId = existing ?? (await this.database.openAgentChat(bot.id));

    if (!threadId) throw new ThreadError(`${bot.name} is archived, so its chat is read-only.`);
    if (!existing) await this.callbacks.snapshotChanged();
    await this.messenger.userSpoke(author, bot.id);

    return {
      threadId,
      delivery: await this.dispatch({ threadId, missionId: null }, command, author),
    };
  }

  private async dispatch(
    target: { readonly threadId: string; readonly missionId: string | null },
    command: MessageCommand,
    author?: Author,
  ): Promise<MessageDelivery> {
    const { threadId } = target;

    if (threadId === target.missionId) await this.handOver(threadId);

    if (!this.runs.busy(threadId) && !(await this.holds(threadId))) {
      const started = await this.begin(command, author).then(
        () => true,
        (cause: unknown) => {
          if (this.runs.busy(threadId)) return false;

          throw cause;
        },
      );

      if (started) return "started";
    }

    if (await this.steerMessage(command, author, undefined, !(await this.holds(threadId))))
      return "steered";

    await this.database.holdMessage(
      {
        id: randomUUID(),
        missionId: target.missionId,
        threadId,
        prompt: command.prompt,
        context: messageContext(
          command.context,
          await this.attachments.stagedMetadata(command.context.attachmentIds),
        ),
      },
      encodeHeldRequest({ command, author }),
    );

    await this.callbacks.snapshotChanged();
    this.release(threadId);

    return "held";
  }

  async agentChat(botId: string, before?: number) {
    if (!(await this.database.bot(botId))) throw new ThreadError("This agent no longer exists.");

    const threadId = await this.database.agentChat(botId);

    return threadId
      ? { botId, threadId, ...(await this.database.agentChatPage(threadId, before)) }
      : { botId, ...emptyChat };
  }

  private async memoryFolder(botId: string): Promise<string> {
    if (!(await this.database.bot(botId))) throw new ThreadError("This agent no longer exists.");

    return agentChatDirectory(this.dataDirectory, botId);
  }

  async agentMemory(botId: string): Promise<ReadonlyArray<AgentMemoryFile>> {
    return listMemory(await this.memoryFolder(botId));
  }

  async saveAgentMemory(
    botId: string,
    name: string,
    content: string,
  ): Promise<ReadonlyArray<AgentMemoryFile>> {
    const folder = await this.memoryFolder(botId);

    await saveMemory(folder, name, content);

    return listMemory(folder);
  }

  async deleteAgentMemory(botId: string, name: string): Promise<ReadonlyArray<AgentMemoryFile>> {
    const folder = await this.memoryFolder(botId);

    await deleteMemory(folder, name);

    return listMemory(folder);
  }

  async agentChange(changeId: string): Promise<AgentChange> {
    const change = await this.database.agentChange(changeId);

    if (!change) throw new ThreadError("This change no longer exists.");

    return change;
  }

  async undoAgentChange(changeId: string): Promise<AgentChange> {
    const change = await this.agentChange(changeId);

    if (change.undoneAt !== null) throw new ThreadError("This change was already undone.");
    const bot = await this.database.bot(change.botId);

    if (!bot) throw new ThreadError("This agent no longer exists.");

    let instructions = null;

    if (change.kind === "rule") {
      const after = withoutRule(bot.instructions, change);

      if (after === null)
        throw new ThreadError(
          "This rule is no longer in the instructions as the agent wrote it. Edit the instructions in Settings instead.",
        );

      instructions = { before: bot.instructions, after };
    } else await undoFileChange(agentChatDirectory(this.dataDirectory, bot.id), change);

    const recorded = await this.database
      .undoAgentChange(changeId, instructions)
      .catch((cause: unknown) => {
        if (cause instanceof AgentChangeConflict)
          throw new ThreadError("The instructions changed meanwhile. Try again.");

        throw cause;
      });

    if (!recorded) throw new ThreadError("This change was already undone.");

    this.callbacks.publish(recorded.event, recorded.threadId);

    if (instructions) await this.callbacks.snapshotChanged();

    return this.agentChange(changeId);
  }

  private async waitingProposal(proposalId: string): Promise<RuleProposal> {
    const proposal = await this.database.ruleProposal(proposalId);

    if (!proposal) throw new ThreadError("This proposal no longer exists.");
    if (proposal.status !== "waiting") throw new ThreadError(proposalAnswered);

    return proposal;
  }

  async saveRuleProposal(proposalId: string, text: string): Promise<AgentChange> {
    const { botId } = await this.waitingProposal(proposalId);
    const bot = await this.database.bot(botId);

    if (!bot) throw new ThreadError("This agent was deleted, so Chef can't save its rule.");

    if (bot.archivedAt !== null)
      throw new ThreadError(`${bot.name} is archived, so Chef can't save its rule.`);

    const addition = ruleAddition(bot.instructions, text);

    if (addition.type === "present")
      throw new ThreadError(`This rule is already in ${bot.name}'s instructions.`);

    if (addition.type === "refused") throw new ThreadError(addition.reason);

    const change = ruleChange(bot, addition);

    const saved = await this.database
      .saveRuleProposal(proposalId, change, { before: bot.instructions, after: addition.after })
      .catch((cause: unknown) => {
        if (cause instanceof AgentChangeConflict)
          throw new ThreadError("The instructions changed meanwhile. Try again.");

        throw cause;
      });

    if (!saved) throw new ThreadError(proposalAnswered);

    this.callbacks.publish(saved.event, saved.threadId);
    await this.callbacks.snapshotChanged();

    return this.agentChange(change.id);
  }

  async refuseRuleProposal(proposalId: string): Promise<void> {
    await this.waitingProposal(proposalId);
    const refused = await this.database.refuseRuleProposal(proposalId);

    if (!refused) throw new ThreadError(proposalAnswered);

    this.callbacks.publish(refused.event, refused.threadId);
  }

  async deleteAgent(botId: string): Promise<void> {
    const threadId = await this.database.agentChat(botId);

    if (!(await this.database.setBotArchived(botId, true)))
      throw new ThreadError("This agent no longer exists.");

    if (threadId) await this.runs.stop(threadId);

    const deleted = await this.database.deleteBot(botId);

    if (!deleted) throw new ThreadError("This agent no longer exists.");

    if (deleted.chatThreadId) await this.runs.discardSessions(deleted.chatThreadId);
    await Promise.all(
      [
        agentChatDirectory(this.dataDirectory, botId),
        ...(deleted.chatThreadId
          ? [
              join(this.dataDirectory, "mission-mentions", deleted.chatThreadId),
              join(this.dataDirectory, "forge-mentions", deleted.chatThreadId),
            ]
          : []),
        ...deleted.attachmentIds.map((id) => join(this.dataDirectory, "attachments", id)),
      ].map((path) => rm(path, { recursive: true, force: true })),
    );

    await this.callbacks.snapshotChanged();
  }

  private async chatAgent(botId: string): Promise<Omit<AgentChat, "threadId">> {
    const snapshot = await this.database.snapshot();
    const bot = await this.database.bot(botId);

    if (!bot) throw new ThreadError("This agent no longer exists.");
    if (bot.archivedAt !== null)
      throw new ThreadError(`${bot.name} is archived, so its chat is read-only.`);

    return { bot, account: await this.accounts.resolve(accountOf(snapshot, bot)) };
  }

  private async beginChat(
    botId: string,
    prompt: string,
    context: ThreadRunContext,
    author?: Author,
    releases?: string,
  ): Promise<void> {
    const { bot, account } = await this.chatAgent(botId);
    const threadId = await this.database.agentChat(bot.id);

    if (!threadId) throw new ThreadError(`${bot.name}'s chat no longer exists.`);

    return this.runs.claim(threadId, async () => {
      const snapshot = await this.database.snapshot();
      const outcomes =
        author === undefined || author.type === "person"
          ? await this.reports.latest(
              bot.id,
              new Set(this.runs.waitingApprovals().map(({ missionId }) => missionId)),
            )
          : [];

      await this.runs.reserveChat(
        { threadId, bot, account },
        {
          others: snapshot.bots.filter((other) => other.id !== bot.id),
          projects: snapshot.projects.filter((project) => project.archivedAt === null),
          missions: snapshot.missions,
        },
        prompt,
        outcomes.length ? { ...context, reports: reportedMissions(outcomes) } : context,
        author,
        releases,
        outcomes.length ? outcomesPrompt(outcomes) : undefined,
      );

      await this.callbacks.snapshotChanged();
    });
  }

  private async holds(threadId: string): Promise<boolean> {
    return (await this.database.heldRequests(threadId)).length > 0;
  }

  private release(threadId: string): void {
    const pass = (this.releasing.get(threadId) ?? Promise.resolve())
      .then(() => this.deliverHeld(threadId))
      .then(() => this.deliverReports(threadId))
      .then(() => this.deliverWakeUps(threadId))
      .catch((cause: unknown) => this.callbacks.reportError(cause));

    this.releasing.set(threadId, pass);
    void pass.then(() => {
      if (this.releasing.get(threadId) === pass) this.releasing.delete(threadId);
    });
  }

  private async deliverHeld(threadId: string): Promise<void> {
    for (const held of await this.database.heldRequests(threadId)) {
      if (this.runs.closing) return;
      const request = decodeHeldRequest(held.request);

      if (!request) {
        await this.drop(held.id, new ThreadError("A held message could no longer be read."));

        continue;
      }

      const { command, author } = request;
      const collaboration =
        command.type === "send-message" &&
        (await this.database.agentMessage(held.id))?.kind === "collaboration"
          ? { missionId: command.missionId, author }
          : null;

      if (!this.runs.busy(threadId)) {
        const outcome = await this.begin(command, author, held.id).then(
          () => "started" as const,
          async (cause: unknown) => {
            if (this.runs.closing) return "closing" as const;
            if (this.runs.busy(threadId)) return "busy" as const;

            if (collaboration) {
              this.callbacks.reportError(cause);
              await this.collaborationFailed(held.id, collaboration, cause);
            } else await this.drop(held.id, cause);

            return "dropped" as const;
          },
        );

        if (outcome === "closing") return;
        if (outcome !== "busy") continue;
      }

      const steered = await this.steerMessage(command, author, held.id).catch(
        async (cause: unknown) => {
          if (collaboration) return false;
          await this.drop(held.id, cause);

          return true;
        },
      );

      if (!steered) return;
      await this.callbacks.snapshotChanged();
    }
  }

  private async steerMessage(
    command: MessageCommand,
    author: Author | undefined,
    heldId: string | undefined,
    deliver = true,
  ): Promise<boolean> {
    if (command.type === "send-agent-message") {
      const { bot } = await this.chatAgent(command.botId);
      const threadId = await this.database.agentChat(bot.id);

      if (!threadId) throw new ThreadError(`${bot.name}'s chat no longer exists.`);

      const skills = await this.runs.validate(null, null, command.prompt, command.context);

      if (!deliver) return false;

      return this.runs.steer(
        threadId,
        null,
        command.prompt,
        command.context,
        skills,
        author,
        heldId,
      );
    }

    const { mission, project } = await this.resolve(command);
    const skills = await this.runs.validate(mission, project, command.prompt, command.context);

    if (!deliver) return false;

    return this.runs.steer(
      command.threadId ?? mission.id,
      project,
      command.prompt,
      command.context,
      skills,
      author,
      heldId,
    );
  }

  private async drop(heldId: string, cause: unknown): Promise<void> {
    if (await this.database.releaseHeldMessage(heldId)) await this.callbacks.snapshotChanged();
    this.callbacks.reportError(cause);
  }

  private async resolve(command: SendMessageCommand): Promise<{
    mission: Mission;
    project: Project | null;
    agent: ResolvedAgentAccount;
  }> {
    const scope = scopeOf(await this.database.snapshot(), command.missionId);

    if (!scope) throw new ThreadError("This Mission no longer exists.");
    const { mission, project } = scope;
    await this.target(mission.id, command.threadId);

    if (!mission.harnessId)
      throw new ThreadError(
        "This historical Mission contains terminal Sessions, not an agent conversation. Start a new mission in its Project.",
        "account",
      );

    if (!mission.agentAccountId)
      throw new ThreadError("This Mission's agent account is unavailable.", "account");

    const agent = await this.accounts.resolve(mission.agentAccountId);

    if (agent.account.harnessId !== mission.harnessId)
      throw new ThreadError("This Mission's agent account association is invalid.", "account");

    assertEngineOptions(agent.account, { effort: command.effort });

    return {
      mission: {
        ...mission,
        model: command.model,
        effort: command.effort,
        effortAuto: command.effortAuto ?? false,
        approvalMode: mission.approvalFromProject ? mission.approvalMode : command.approvalMode,
      },
      project,
      agent,
    };
  }

  private begin(command: MessageCommand, author?: Author, releases?: string): Promise<void> {
    if (command.type === "send-agent-message")
      return this.beginChat(command.botId, command.prompt, command.context, author, releases);

    const threadId = command.threadId ?? command.missionId;

    return this.runs.claim(threadId, async () => {
      const { mission, project, agent } = await this.resolve(command);

      await this.runs.reserve(
        mission,
        project,
        agent,
        command.prompt,
        command.context,
        false,
        new Map(),
        { author, releases },
      );

      await this.callbacks.snapshotChanged();
    });
  }

  private settled({ threadId, status, id, continues }: SettledRun): void {
    const ending = this.messenger
      .answerAsks(threadId)
      .catch((cause: unknown) => this.callbacks.reportError(cause));

    if (!continues) this.whileOpen(this.reportRun(threadId, status, id));

    if (!this.runs.closing)
      void ending.then(() => this.handOver(threadId)).then(() => this.release(threadId));
  }

  async recover(): Promise<void> {
    for (const missionId of await this.database.pendingHandOffs()) await this.handOver(missionId);
    for (const threadId of await this.database.heldThreads()) this.release(threadId);

    await this.messenger.answerAsks();
    await this.reports.recover();

    for (const missionId of new Set(
      (await this.database.undeliveredWakeUps()).map((wakeUp) => wakeUp.missionId),
    ))
      this.release(missionId);
  }

  wakeUp(missionId: string): void {
    this.release(missionId);
  }

  private async deliverWakeUps(threadId: string): Promise<void> {
    if (this.runs.closing) return;
    if ((await this.database.threadMission(threadId)) !== threadId || (await this.holds(threadId)))
      return;

    let length = 0;
    const pending = (await this.database.undeliveredWakeUps(threadId))
      .slice(0, pullRequestWakeUpBatch)
      .filter((wakeUp, index) => {
        length += wakeUp.prompt.length;

        return index === 0 || length <= wakeUpPromptLimit;
      });

    if (pending.length === 0) return;
    await this.handOver(threadId);
    const scope = scopeOf(await this.database.snapshot(), threadId);

    if (!scope || scope.mission.archivedAt !== null) return;
    const { mission } = scope;
    const prompt = pending.map((wakeUp) => wakeUp.prompt).join("\n\n");
    const context: ThreadRunContext = {
      mentions: [],
      attachmentIds: [],
      pullRequests: pending.map((wakeUp) => wakeUp.wakeUp),
    };

    const command: SendMessageCommand = {
      type: "send-message",
      missionId: mission.id,
      threadId,
      prompt,
      model: mission.model,
      effort: mission.effort,
      effortAuto: mission.effortAuto,
      approvalMode: mission.approvalMode,
      context: { mentions: [], attachmentIds: [] },
    };

    if (!this.runs.busy(threadId)) {
      const started = await this.runs
        .claim(threadId, async () => {
          const resolved = await this.resolve(command);

          await this.runs.reserve(
            resolved.mission,
            resolved.project,
            resolved.agent,
            prompt,
            context,
            false,
            new Map(),
            { author: chefAuthor },
          );

          await this.callbacks.snapshotChanged();
        })
        .then(
          () => true,
          (cause: unknown) => {
            if (this.runs.busy(threadId)) return false;

            throw cause;
          },
        );

      if (started) return;
    }

    if (await this.runs.steer(threadId, scope.project, prompt, context, [], chefAuthor))
      await this.callbacks.snapshotChanged();
  }

  private whileOpen(work: Promise<void>): void {
    const tracked = work.catch((cause: unknown) => this.callbacks.reportError(cause));

    this.reporting.add(tracked);
    void tracked.then(() => this.reporting.delete(tracked));
  }

  private async reportRun(threadId: string, status: ThreadStatus, runId: string): Promise<void> {
    const kind = reportKinds[status];

    if (!kind) return;
    const missionId = await this.database.threadMission(threadId);

    if (!missionId) return;
    const mission = (await this.database.snapshot()).missions.find((item) => item.id === missionId);

    if (!mission?.ownerBotId) return;
    const events = status === "interrupted" ? [] : await this.prompts.replay(threadId);
    const detail =
      status === "interrupted"
        ? interruptedDetail
        : status === "completed"
          ? chatMessages(events)
              .messages.filter((message) => message.runId === runId && message.role === "assistant")
              .at(-1)?.text
          : events.findLast(
              (event): event is Extract<typeof event, { type: "run-status" }> =>
                event.runId === runId && event.type === "run-status" && event.status === "failed",
            )?.message;

    await this.reports.report({ missionId, source: runId, kind, detail: reportDetail(detail) });
  }

  private waitingReport(run: LiveRun, approvalId: string, ask: ApprovalAsk): void {
    const mission = run.mission;

    if (!mission || this.runs.closing) return;
    this.whileOpen(
      this.reports.report({
        missionId: mission.id,
        source: approvalId,
        kind: "waiting",
        detail: waitingDetail(ask, this.reports.timing.waitingMs),
      }),
    );
  }

  private async reportsDue(botId: string): Promise<void> {
    try {
      if (this.runs.closing) return;
      const bot = await this.database.bot(botId);

      if (!bot || bot.archivedAt !== null) return;
      const existing = await this.database.agentChat(botId);
      const threadId = existing ?? (await this.database.openAgentChat(botId));

      if (!threadId) return;
      if (!existing) await this.callbacks.snapshotChanged();
      this.release(threadId);
    } catch (cause) {
      this.callbacks.reportError(cause);
    }
  }

  private async deliverReports(threadId: string): Promise<void> {
    if (this.runs.closing) return;
    const thread = await this.database.thread(threadId);
    const botId = thread?.missionId === null ? thread.botId : null;

    if (botId === null || botId === undefined || this.runs.busy(threadId)) return;
    if (await this.holds(threadId)) return;
    const reports = await this.reports.ready(botId);

    if (reports.length === 0) return;
    const prompt = reportsPrompt(reports);
    const context: ThreadRunContext = {
      mentions: [],
      attachmentIds: [],
      reports: reportedMissions(reports),
    };

    await this.beginChat(botId, prompt, context, chefAuthor).catch((cause: unknown) => {
      if (!this.runs.busy(threadId)) throw cause;
    });
  }

  async target(missionId: string | null, threadId?: string): Promise<string> {
    const id = threadId ?? missionId;

    if (missionId === null) {
      const thread = id === null ? null : await this.database.thread(id);

      if (id === null || thread?.missionId !== null)
        throw new ThreadError("This agent chat no longer exists.");

      return id;
    }

    if (id !== missionId || (await this.database.threadMission(id)) !== missionId)
      throw new ThreadError("This conversation no longer belongs to the Mission.");

    return id;
  }

  async replay(missionId: string, threadId = missionId, after = 0) {
    const mission = (await this.database.snapshot()).missions.find((item) => item.id === missionId);

    if (!mission) throw new ThreadError("This Mission no longer exists.");
    await this.target(missionId, threadId);
    const replay = await this.database.threadReplay(threadId, after);

    return { mission, threadId, ...replay };
  }

  activity(): MissionActivity[] {
    return this.runs.activity();
  }

  chatActivity(): AgentChatActivity[] {
    return this.runs.chatActivity();
  }

  waitingApprovals(): WaitingApproval[] {
    return this.runs.waitingApprovals();
  }

  compactingThreadIds(): string[] {
    return this.runs.compactingThreadIds();
  }

  // SAFETY: thread ids are unique across Missions, so a run is found by its thread alone.
  async cancel(threadId: string): Promise<void> {
    return this.runs.cancel(threadId);
  }

  async rewind(missionId: string, threadId: string, messageId: string): Promise<void> {
    const mission = (await this.database.snapshot()).missions.find((item) => item.id === missionId);

    if (!mission) throw new ThreadError("This Mission no longer exists.");
    assertWritable(mission);

    if (!mission.harnessId || !EngineRegistry.find(mission.harnessId)?.capabilities.session.rewind)
      throw new ThreadError("This Mission's harness doesn't support rewinding.");

    await this.runs.rewind(threadId, messageId);
  }

  async fork(missionId: string, threadId: string, messageId: string): Promise<Mission> {
    if (this.runs.closing) throw new ThreadError("The local service is shutting down.");
    const snapshot = await this.database.snapshot();
    const source = snapshot.missions.find((item) => item.id === missionId);

    if (!source) throw new ThreadError("This Mission no longer exists.");
    if (!source.harnessId || !EngineRegistry.find(source.harnessId)?.capabilities.session.rewind)
      throw new ThreadError("This Mission's harness doesn't support forking.");

    const project =
      source.projectId === null
        ? null
        : snapshot.projects.find((item) => item.id === source.projectId);

    if (project === undefined) throw new ThreadError("This Project no longer exists.", "project");

    const createdAt = new Date().toISOString();
    const fork: Mission = {
      id: randomUUID(),
      projectId: source.projectId,
      name: source.name === defaultMissionName ? defaultMissionName : `Fork of ${source.name}`,
      mode: "worktree",
      harnessId: source.harnessId,
      agentAccountId: source.agentAccountId,
      model: source.model,
      effort: source.effort,
      effortAuto: source.effortAuto ?? false,
      approvalMode: source.approvalMode,
      approvalFromProject: source.approvalFromProject ?? false,
      workspaces: [],
      lastActivityAt: createdAt,
      lastReadAt: createdAt,
      archivedAt: null,
      parentMissionId: null,
      ownerBotId: source.ownerBotId,
      startedFrom: null,
    };

    const forked = await this.runs.claim(threadId, async () => {
      const session = await this.database.threadSession(threadId);
      const sessionWorkspace = source.workspaces.find(
        (workspace) => workspace.workspacePath === session?.cwd,
      );

      let attachments: ReadonlyArray<{ from: string; to: string }> = [];

      await forkWorkspaces(
        project?.repositories ?? [],
        source.workspaces,
        join(this.dataDirectory, "worktrees", fork.id),
        async (workspaces) => {
          attachments = await this.database
            .forkThread({
              threadId,
              messageId,
              mission: { ...fork, workspaces },
              cwd:
                workspaces.find(
                  (workspace) => workspace.repositoryId === sessionWorkspace?.repositoryId,
                )?.workspacePath ?? null,
            })
            .catch((cause: unknown) => {
              throw cause instanceof ThreadForkError ? new ThreadError(cause.message) : cause;
            });
        },
        AbortSignal.timeout(120_000),
      );

      return attachments;
    });

    await this.attachments.copyAttachments(forked);

    return fork;
  }

  async respond(
    threadId: string,
    approvalId: string,
    decision: "allow" | "deny",
    answers?: Readonly<Record<string, string>>,
    scope: "once" | "always" = "once",
    credentials?: CredentialAnswer,
  ): Promise<void> {
    return this.runs.respond(threadId, approvalId, decision, answers, scope, credentials);
  }

  async stageAttachment(input: {
    name: string;
    mediaType: string;
    data: string;
  }): Promise<MessageAttachment> {
    if (this.runs.closing) throw new ThreadError("The local service is shutting down.");

    return this.attachments.stageAttachment(input);
  }

  async attachmentContent(
    missionId: string | null,
    threadId: string | undefined,
    attachmentId: string,
  ): Promise<{ attachment: MessageAttachment; data: string }> {
    return this.attachments.attachmentContent(
      missionId === null
        ? { kind: "chat", threadId: await this.target(null, threadId) }
        : { kind: "mission", missionId },
      attachmentId,
    );
  }

  stagedAttachments(
    attachmentIds: ReadonlyArray<string>,
  ): Promise<{ images: AgentImage[]; others: MessageAttachment[] }> {
    return this.attachments.stagedAttachments(attachmentIds);
  }

  sweepAttachments(): Promise<void> {
    return this.attachments.sweepAttachments();
  }

  async close(): Promise<void> {
    this.reports.close();
    await this.runs.close();

    while (this.reporting.size > 0) await Promise.allSettled(this.reporting);
  }
}
