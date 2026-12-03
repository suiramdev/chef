import { randomUUID } from "node:crypto";

import type { Database } from "@chef/database";
import {
  addressedAgents,
  defaultMissionLayout,
  defaultMissionName,
  type ThreadStatus,
  type MessageAttachment,
  type Project,
  type PromptQueue as PromptQueueView,
  type Mission,
  type MissionActivity,
} from "@chef/domain";
import type { MessageDelivery, SendMessageCommand, StartMissionCommand } from "@chef/protocol";

import { AgentAccountManager, type ResolvedAgentAccount } from "../agents/accounts";
import type { LiveSessions } from "../agents/live-sessions";
import type { AgentImage } from "../agents/request";
import { runEngineTurn } from "../agents/run";
import { unsupportedEngineOption, type RequestedEngineOptions } from "../engines/options";
import { EngineRegistry } from "../engines/registry";
import { makeGenerate } from "../generation/generation";
import { assertBranchAvailable, type BranchChoice } from "../missions/branches";
import { AttachmentService } from "./attachment-service";
import { ThreadError } from "./errors";
import type { Coalescing } from "./event-projector";
import type { ThreadCallbacks } from "./live-run";
import { PromptAssembler } from "./prompt-assembler";
import { PromptQueue } from "./prompt-queue";
import { RunService } from "./run-service";

function assertEngineOptions(
  account: ResolvedAgentAccount["account"],
  options: RequestedEngineOptions,
): void {
  const driver = EngineRegistry.find(account.harnessId);
  const unsupported = driver ? unsupportedEngineOption(driver, options) : null;

  if (unsupported) throw unsupported;
}

const acceptsMidTurnMessage = (context: SendMessageCommand["context"]) =>
  addressedAgents(context).botIds.length === 0;

export class ThreadManager {
  private readonly attachments: AttachmentService;
  private readonly runs: RunService;
  private readonly queue = new PromptQueue();

  constructor(
    private readonly database: Database,
    dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly callbacks: ThreadCallbacks,
    options: { readonly coalescing?: Coalescing; readonly sessions?: LiveSessions } = {},
  ) {
    this.attachments = new AttachmentService(database, dataDirectory);
    this.runs = new RunService({
      database,
      dataDirectory,
      callbacks,
      generate: makeGenerate(database),
      attachments: this.attachments,
      prompts: new PromptAssembler(database, dataDirectory),
      runTurn: runEngineTurn,
      sessions: options.sessions,
      coalescing: options.coalescing,
      settled: (threadId, status) => this.settled(threadId, status),
      startMission: (parent, prompt, projectId) => this.startChild(parent, prompt, projectId),
    });
  }

  async start(
    command: StartMissionCommand,
    parentMissionId: string | null = null,
  ): Promise<Mission> {
    const snapshot = await this.database.snapshot();
    const project =
      command.projectId === null
        ? null
        : snapshot.projects.find((item) => item.id === command.projectId);

    if (project === undefined) throw new ThreadError("This Project no longer exists.", "project");
    const repositories = project?.repositories ?? [];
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
      workspaces: [],
      layout: defaultMissionLayout,
      lastActivityAt: createdAt,
      lastReadAt: createdAt,
      archivedAt: null,
      parentMissionId,
    };

    const requested = [
      ...(command.baseBranches ?? []).map((item) => ({ ...item, kind: "base" as const })),
      ...(command.existingBranches ?? []).map((item) => ({ ...item, kind: "existing" as const })),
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

    await this.runs.reserve(
      mission,
      project,
      agent,
      command.prompt,
      command.context,
      true,
      branches,
    );

    return mission;
  }

  // SAFETY: an agent starts a Mission through the same path as the user, in a worktree with its parent's agent account and settings; the snapshot broadcast is what start-mission sends after it.
  private async startChild(
    parent: Mission,
    prompt: string,
    projectId: string | null | undefined,
  ): Promise<Mission> {
    if (!parent.agentAccountId)
      throw new ThreadError("This Mission's agent account is unavailable.", "account");

    const target = projectId === undefined ? parent.projectId : projectId;

    if (
      target !== null &&
      !(await this.database.snapshot()).projects.some((item) => item.id === target)
    )
      throw new ThreadError(`There is no Project with id ${target}.`, "project");

    const mission = await this.start(
      {
        type: "start-mission",
        projectId: target,
        agentAccountId: parent.agentAccountId,
        model: parent.model,
        effort: parent.effort,
        effortAuto: parent.effortAuto ?? false,
        approvalMode: parent.approvalMode,
        mode: "worktree",
        prompt,
        context: { mentions: [], attachmentIds: [] },
      },
      parent.id,
    );

    await this.callbacks.snapshotChanged();

    return mission;
  }

  async send(command: SendMessageCommand): Promise<MessageDelivery> {
    const threadId = command.threadId ?? command.missionId;

    if (!this.runs.busy(threadId)) {
      await this.begin(command, true);

      return "started";
    }

    if (await this.steer(command, command.delivery === "steer" ? "requested" : "never"))
      return "steered";

    this.queue.add(command, await this.attachments.stagedMetadata(command.context.attachmentIds));
    await this.callbacks.snapshotChanged();
    this.drainIfIdle(threadId);

    return "queued";
  }

  queues(): PromptQueueView[] {
    return this.queue.view();
  }

  async removeQueued(threadId: string, promptId: string): Promise<void> {
    if (!this.queue.take(threadId, promptId))
      throw new ThreadError("This queued message was already sent or removed.");

    await this.callbacks.snapshotChanged();
  }

  async moveQueued(threadId: string, promptId: string, toIndex: number): Promise<void> {
    const moved = this.queue.move(threadId, promptId, toIndex);

    if (moved === "missing")
      throw new ThreadError("This queued message was already sent or removed.");

    if (moved === "moved") await this.callbacks.snapshotChanged();
  }

  async resumeQueued(threadId: string): Promise<void> {
    if (!this.queue.resume(threadId)) return;

    await this.callbacks.snapshotChanged();
    this.drainIfIdle(threadId);
  }

  async clearQueued(threadId: string): Promise<void> {
    if (this.queue.clear(threadId)) await this.callbacks.snapshotChanged();
  }

  async steerQueued(threadId: string, promptId: string): Promise<MessageDelivery> {
    const taken = this.queue.take(threadId, promptId);

    if (!taken) throw new ThreadError("This queued message was already sent or removed.");
    const { message, index, paused } = taken;

    const result = await (async () => {
      if (!this.runs.busy(threadId)) {
        await this.begin(message.command, false);

        return "started" as const;
      }

      if (!(await this.steer(message.command, "required")))
        throw new ThreadError("The agent can't take this message right now, so it stays queued.");

      return "steered" as const;
    })()
      .catch((cause: unknown) => {
        this.queue.restore(message, index, paused);

        throw cause;
      })
      .finally(() => this.callbacks.snapshotChanged());

    return result;
  }

  private async steer(
    command: SendMessageCommand,
    intent: "never" | "requested" | "required",
  ): Promise<boolean> {
    const { mission, project, agent } = await this.resolve(command);

    if (!acceptsMidTurnMessage(command.context)) {
      if (intent === "required")
        throw new ThreadError("A message for an agent waits until the current reply ends.");

      return false;
    }

    if (
      intent === "required" &&
      !EngineRegistry.find(agent.account.harnessId)?.capabilities.turns.steer
    )
      throw new ThreadError("This agent can't take messages mid-response.");

    const skills = await this.runs.validate(mission, project, command.prompt, command.context);

    return (
      intent !== "never" &&
      this.runs.steer(
        command.threadId ?? mission.id,
        project,
        command.prompt,
        command.context,
        skills,
      )
    );
  }

  private async resolve(
    command: SendMessageCommand,
  ): Promise<{ mission: Mission; project: Project | null; agent: ResolvedAgentAccount }> {
    const snapshot = await this.database.snapshot();
    const mission = snapshot.missions.find((item) => item.id === command.missionId);
    const project =
      mission?.projectId === null
        ? null
        : snapshot.projects.find((item) => item.id === mission?.projectId);

    if (!mission || project === undefined) throw new ThreadError("This Mission no longer exists.");
    await this.target(mission.id, command.threadId);

    if (!mission.harnessId)
      throw new ThreadError(
        "This historical Mission contains terminal Sessions, not an agent thread. Start a new thread in its Project.",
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
        approvalMode: command.approvalMode,
      },
      project,
      agent,
    };
  }

  private begin(command: SendMessageCommand, resume: boolean): Promise<void> {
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
        threadId,
      );

      if (resume) this.queue.resume(threadId);
      await this.callbacks.snapshotChanged();
    });
  }

  private settled(threadId: string, status: ThreadStatus): void {
    if (this.runs.closing) return;

    if (status === "completed") this.drainSoon(threadId);
    else if (this.queue.pause(threadId))
      void this.callbacks
        .snapshotChanged()
        .catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  private drainIfIdle(threadId: string): void {
    if (!this.runs.busy(threadId)) this.drainSoon(threadId);
  }

  private drainSoon(threadId: string): void {
    void this.drain(threadId).catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  private async drain(threadId: string): Promise<void> {
    if (this.runs.busy(threadId) || this.runs.closing) return;
    const message = this.queue.next(threadId);

    if (!message) return;

    await this.begin(message.command, true).catch(async (cause: unknown) => {
      this.queue.restore(message);

      if (!this.runs.busy(threadId)) {
        this.queue.pause(threadId);
        this.callbacks.reportError(cause);
      }

      await this.callbacks.snapshotChanged();
    });
  }

  async create(missionId: string): Promise<string> {
    if (this.runs.closing) throw new ThreadError("The local service is shutting down.");
    const mission = (await this.database.snapshot()).missions.find((item) => item.id === missionId);

    if (!mission) throw new ThreadError("This Mission no longer exists.");
    if (!mission.harnessId)
      throw new ThreadError(
        "This historical Mission contains terminal Sessions, not an agent thread. Start a new thread in its Project.",
        "account",
      );

    return this.database.createThread(missionId);
  }

  async target(missionId: string, threadId = missionId): Promise<string> {
    if ((await this.database.threadMission(threadId)) !== missionId)
      throw new ThreadError("This thread no longer belongs to the Mission.");

    return threadId;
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

  // SAFETY: thread ids are unique across Missions, so a run is found by its thread alone.
  cancel(threadId: string): Promise<void> {
    return this.runs.cancel(threadId);
  }

  async rewind(missionId: string, threadId: string, messageId: string): Promise<void> {
    const mission = (await this.database.snapshot()).missions.find((item) => item.id === missionId);

    if (!mission) throw new ThreadError("This Mission no longer exists.");
    if (!mission.harnessId || !EngineRegistry.find(mission.harnessId)?.capabilities.session.rewind)
      throw new ThreadError("This Mission's harness doesn't support rewinding.");

    await this.runs.rewind(threadId, messageId);
  }

  async respond(
    threadId: string,
    approvalId: string,
    decision: "allow" | "deny",
    answers?: Readonly<Record<string, string>>,
    scope: "once" | "always" = "once",
  ): Promise<void> {
    return this.runs.respond(threadId, approvalId, decision, answers, scope);
  }

  async stageAttachment(input: {
    name: string;
    mediaType: string;
    data: string;
  }): Promise<MessageAttachment> {
    if (this.runs.closing) throw new ThreadError("The local service is shutting down.");

    return this.attachments.stageAttachment(input);
  }

  attachmentContent(
    missionId: string,
    attachmentId: string,
  ): Promise<{ attachment: MessageAttachment; data: string }> {
    return this.attachments.attachmentContent(missionId, attachmentId);
  }

  stagedAttachments(
    attachmentIds: ReadonlyArray<string>,
  ): Promise<{ images: AgentImage[]; others: MessageAttachment[] }> {
    return this.attachments.stagedAttachments(attachmentIds);
  }

  sweepAttachments(): Promise<void> {
    return this.attachments.sweepAttachments();
  }

  close(): Promise<void> {
    return this.runs.close();
  }
}
