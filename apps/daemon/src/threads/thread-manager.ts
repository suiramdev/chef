import { randomUUID } from "node:crypto";

import type { Database } from "@chef/database";
import {
  addressedAgents,
  defaultMissionName,
  type AgentReference,
  type MissionTask,
  missionTaskResultLimit,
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
import { authorOf, participantOf, sameAgent } from "./agent-service";
import { AttachmentService } from "./attachment-service";
import { ThreadError } from "./errors";
import type { Coalescing } from "./event-projector";
import type { ThreadCallbacks } from "./live-run";
import { PromptAssembler } from "./prompt-assembler";
import { PromptQueue } from "./prompt-queue";
import { RunService, WorkspaceBusyError } from "./run-service";

// SAFETY: at most this many tasks of one Mission run at once; edit tasks take one of them at a time.
const maxRunningTasks = 3;

const taskOutcomes: Partial<Record<ThreadStatus, "done" | "failed" | "stopped">> = {
  completed: "done",
  failed: "failed",
  cancelled: "stopped",
};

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

// SAFETY: the default agent shows as Chef in the interface, so the texts users read name it that way.
const shownName = (agent: AgentReference) => (agent.botId === null ? "Chef" : agent.name);

function taskBrief(task: MissionTask): string {
  return [
    `${shownName(task.creator)} handed you this task, "${task.title}". It runs in a thread of its own; when you finish, end with your result, which goes back to ${shownName(task.creator)}.`,
    task.access === "read"
      ? "This is a read task: read files and report back, but run no commands and change no files; Chef refuses them."
      : "",
    task.brief,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const resumedBrief =
  "This task was interrupted before it finished. Check the current state of the files before you go on, since part of the work may already be done, then finish the task and end with your result.";

function resultsPrompt(tasks: ReadonlyArray<MissionTask>): string {
  return [
    `${tasks.length === 1 ? "A task you handed off has" : "Tasks you handed off have"} ended. Carry on with the work using ${tasks.length === 1 ? "its result" : "their results"}.`,
    ...tasks.map(
      (task) =>
        `## Task "${task.title}" by ${shownName(task.assignee)}: ${task.status}\n\n${task.result ?? "(No result.)"}`,
    ),
  ].join("\n\n");
}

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
  private readonly prompts: PromptAssembler;
  private readonly scheduling = new Map<string, Promise<void>>();

  constructor(
    private readonly database: Database,
    dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly callbacks: ThreadCallbacks,
    options: {
      readonly coalescing?: Coalescing;
      readonly sessions?: LiveSessions;
    } = {},
  ) {
    this.attachments = new AttachmentService(database, dataDirectory);
    this.prompts = new PromptAssembler(database, dataDirectory);
    this.runs = new RunService({
      database,
      dataDirectory,
      callbacks,
      generate: makeGenerate(database),
      attachments: this.attachments,
      prompts: this.prompts,
      runTurn: runEngineTurn,
      sessions: options.sessions,
      coalescing: options.coalescing,
      settled: (threadId, status) => this.settled(threadId, status),
      taskCreated: (task) => this.taskCreated(task),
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
      lastActivityAt: createdAt,
      lastReadAt: createdAt,
      archivedAt: null,
      parentMissionId,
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
        effortAuto: parent.effortAuto,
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

  // SAFETY: how a task ended is saved even while the daemon shuts down; queued prompts start only after it is, so the task's result is read from the turn that just ended.
  private settled(threadId: string, status: ThreadStatus): void {
    const ending = this.ended(threadId, status).catch((cause: unknown) =>
      this.callbacks.reportError(cause),
    );

    if (this.runs.closing) return;

    if (status === "completed") void ending.then(() => this.drainSoon(threadId));
    else if (this.queue.pause(threadId))
      void this.callbacks
        .snapshotChanged()
        .catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  // SAFETY: a run ended: save how its task ended, deliver the results waiting for this thread and for the task's creator, and start what the freed workspace lease allows.
  private async ended(threadId: string, status: ThreadStatus): Promise<void> {
    const task = await this.database.threadTask(threadId);
    const outcome = taskOutcomes[status];

    if (task && outcome && (task.status === "running" || task.status === "awaiting-approval")) {
      const result = outcome === "stopped" ? null : await this.taskResult(task);

      if (await this.database.finishTask(task.id, outcome, result))
        await this.callbacks.snapshotChanged();
    } else if (
      task &&
      outcome === "done" &&
      (task.status === "done" || task.status === "failed") &&
      (await this.database.tasksCreatedIn(task.threadId)).length > 0
    ) {
      // SAFETY: the finished task's own tasks reported back and it took another turn; that turn's answer is its result now, delivered again to its creator.
      if (await this.database.refreshTaskResult(task.id, await this.taskResult(task)))
        await this.callbacks.snapshotChanged();
    }

    const missionId = task?.missionId ?? (await this.database.threadMission(threadId));

    // SAFETY: this thread's results first, then those that waited on a busy thread or on the workspace lease this run may have freed.
    const creators = missionId
      ? (await this.database.undeliveredTasks({ missionId })).map(
          (waiting) => waiting.creatorThreadId,
        )
      : [];

    for (const creatorThreadId of new Set([threadId, ...creators]))
      await this.deliver(creatorThreadId);

    if (missionId) this.schedule(missionId);
  }

  // SAFETY: a task's result waits while its thread runs or its own tasks are still out, so its creator hears the answer that includes their results.
  private async held(task: MissionTask): Promise<boolean> {
    if (this.runs.busy(task.threadId)) return true;

    const [children, undelivered] = await Promise.all([
      this.database.tasksCreatedIn(task.threadId),
      this.database.undeliveredTasks({ creatorThreadId: task.threadId }),
    ]);

    return (
      undelivered.length > 0 ||
      children.some(
        (child) =>
          child.status === "running" ||
          child.status === "awaiting-approval" ||
          (child.status === "ready" && !child.interrupted),
      )
    );
  }

  // SAFETY: the result is what the assignee replied since the last prompt, whoever wrote that prompt (the creator's brief or the user).
  private async taskResult(task: MissionTask): Promise<string | null> {
    const { messages } = await this.prompts.chatLog(task.threadId);
    const last = messages.findLastIndex((message) => message.role === "user");
    const replies = messages.slice(last + 1).map((message) => message.text.trim());
    const text = replies.join("\n\n");

    return text
      ? text.length > missionTaskResultLimit
        ? `${text.slice(0, missionTaskResultLimit - 20)}\n\n(Result cut short.)`
        : text
      : null;
  }

  private taskCreated(task: MissionTask): void {
    void this.callbacks
      .snapshotChanged()
      .catch((cause: unknown) => this.callbacks.reportError(cause));

    this.schedule(task.missionId);
  }

  async restartTask(missionId: string, taskId: string): Promise<void> {
    if (this.runs.closing) throw new ThreadError("The local service is shutting down.");
    const task = await this.database.task(taskId);

    if (!task || task.missionId !== missionId) throw new ThreadError("This task no longer exists.");
    if (this.runs.busy(task.threadId))
      throw new ThreadError(
        "This task's thread has an active run. Wait for it to finish or stop it first.",
      );

    if (!(await this.database.restartTask(missionId, taskId)))
      throw new ThreadError("Only a stopped, failed or interrupted task can be restarted.");

    await this.callbacks.snapshotChanged();
    this.schedule(missionId);
  }

  // SAFETY: at boot, ready tasks start and results that never reached their creator are delivered; interrupted tasks wait for the user.
  async recover(): Promise<void> {
    for (const missionId of await this.database.readyMissions()) this.schedule(missionId);

    for (const threadId of new Set(
      (await this.database.undeliveredTasks()).map((task) => task.creatorThreadId),
    ))
      await this.deliver(threadId);
  }

  // SAFETY: one scheduler pass per Mission at a time; claims are atomic in the database, so a pass never starts a task twice.
  private schedule(missionId: string): void {
    const pass = (this.scheduling.get(missionId) ?? Promise.resolve())
      .then(() => this.startReady(missionId))
      .catch((cause: unknown) => this.callbacks.reportError(cause));

    this.scheduling.set(missionId, pass);
    void pass.then(() => {
      if (this.scheduling.get(missionId) === pass) this.scheduling.delete(missionId);
    });
  }

  private async startReady(missionId: string): Promise<void> {
    while (!this.runs.closing) {
      const task = await this.database.claimTask(
        missionId,
        this.runs.workspaceFree(missionId),
        maxRunningTasks,
      );

      if (!task || !(await this.startTask(task))) return;
    }
  }

  // SAFETY: a task runs in its own thread as its assignee, with the Mission's saved settings; a resumed task continues its saved engine session.
  private async startTask(task: MissionTask): Promise<boolean> {
    try {
      const snapshot = await this.database.snapshot();
      const scope = scopeOf(snapshot, task.missionId);

      if (!scope) throw new ThreadError("This Mission no longer exists.");
      const { mission, project } = scope;

      if (!mission.agentAccountId)
        throw new ThreadError("This Mission's agent account is unavailable.", "account");

      if (
        task.assignee.botId !== null &&
        !snapshot.bots.some((bot) => bot.id === task.assignee.botId)
      )
        throw new ThreadError(`${task.assignee.name} no longer exists.`);

      const agent = await this.accounts.resolve(mission.agentAccountId);
      // SAFETY: resumed only when the task already started here (its brief, written by an agent, is in the thread); a message the user left before it started doesn't replace its brief.
      const resumed = (await this.prompts.chatLog(task.threadId)).messages.some(
        (message) => message.role === "user" && message.author.type !== "person",
      );

      await this.runs.claim(task.threadId, () =>
        this.runs.reserve(
          mission,
          project,
          agent,
          resumed ? resumedBrief : taskBrief(task),
          {
            mentions: [],
            attachmentIds: [],
            recipients: [participantOf(task.assignee)],
          },
          false,
          new Map(),
          task.threadId,
          { task, author: authorOf(task.creator) },
        ),
      );

      await this.callbacks.snapshotChanged();

      return true;
    } catch (cause) {
      // SAFETY: the workspace or the task's thread is busy; the task waits, ready, until that run ends and schedules again.
      if (cause instanceof WorkspaceBusyError || this.runs.busy(task.threadId)) {
        await this.database.setTaskStatus(task.id, "ready");
        await this.callbacks.snapshotChanged();

        return false;
      }

      const message = cause instanceof Error ? cause.message : "The task couldn't start.";

      await this.database.finishTask(task.id, "failed", `The task couldn't start: ${message}`);
      await this.callbacks.snapshotChanged();
      await this.deliver(task.creatorThreadId);

      return true;
    }
  }

  // SAFETY: results reach the creator's thread as one message, saved with their delivered mark, and start the creator's turn; a busy creator gets them grouped into its next turn, and a creator that no longer exists gets them without a turn.
  private async deliver(threadId: string): Promise<void> {
    if (this.runs.closing || this.runs.busy(threadId)) return;
    const waiting: MissionTask[] = [];

    for (const task of await this.database.undeliveredTasks({ creatorThreadId: threadId }))
      if (!(await this.held(task))) waiting.push(task);

    const creator = waiting[0]?.creator;

    if (!creator) return;

    // SAFETY: one delivery carries one assignee's results, so its message is authored by that agent.
    const assignee = waiting[0]!.assignee;
    const tasks = waiting.filter(
      (task) => sameAgent(task.creator, creator) && sameAgent(task.assignee, assignee),
    );

    const author = authorOf(assignee);
    const snapshot = await this.database.snapshot();
    const scope = scopeOf(snapshot, tasks[0]!.missionId);

    if (!scope) return;
    const { mission, project } = scope;

    const prompt = resultsPrompt(tasks);
    const ids = tasks.map((task) => task.id);
    const present = creator.botId === null || snapshot.bots.some((bot) => bot.id === creator.botId);

    try {
      if (!present || !mission.agentAccountId) {
        await this.runs.post(mission, threadId, prompt, ids, author);
        await this.deliver(threadId);

        return;
      }

      const agent = await this.accounts.resolve(mission.agentAccountId);
      // SAFETY: results reaching a task's thread continue that task, with its access: a read task stays read-only.
      const owner = (await this.database.threadTask(threadId)) ?? undefined;

      await this.runs.claim(threadId, () =>
        this.runs.reserve(
          mission,
          project,
          agent,
          prompt,
          {
            mentions: [],
            attachmentIds: [],
            recipients: [participantOf(creator)],
          },
          false,
          new Map(),
          threadId,
          { task: owner, delivers: ids, author },
        ),
      );

      await this.callbacks.snapshotChanged();
    } catch (cause) {
      // SAFETY: another run took the thread or the workspace first; the results go once that run ends.
      if (!(cause instanceof WorkspaceBusyError) && !this.runs.busy(threadId))
        this.callbacks.reportError(cause);
    }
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
  // SAFETY: a task still waiting its turn has no run; stopping its thread stops the task.
  async cancel(threadId: string): Promise<void> {
    if (!this.runs.busy(threadId)) {
      const task = await this.database.threadTask(threadId);

      if (task?.status === "ready" && (await this.database.stopTask(task.missionId, task.id))) {
        await this.callbacks.snapshotChanged();

        return;
      }
    }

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
