import { randomUUID } from "node:crypto";

import type { Database } from "@chef/database";
import {
  defaultTaskLayout,
  defaultTaskName,
  type ThreadStatus,
  type MessageAttachment,
  type Project,
  type PromptQueue as PromptQueueView,
  type Task,
  type TaskActivity,
} from "@chef/domain";
import type { MessageDelivery, SendMessageCommand, StartTaskCommand } from "@chef/protocol";

import { AgentAccountManager, type ResolvedAgentAccount } from "./agent-accounts";
import { runEngineTurn, type AgentImage } from "./agents";
import { unsupportedEngineOption, type RequestedEngineOptions } from "./engines/EngineOptions";
import { EngineRegistry } from "./engines/EngineRegistry";
import { AttachmentService } from "./threads/AttachmentService";
import type { Coalescing } from "./threads/EventProjector";
import { makeGenerate } from "./threads/Generation";
import { PromptAssembler } from "./threads/PromptAssembler";
import { PromptQueue } from "./threads/PromptQueue";
import { RunService, type ThreadCallbacks } from "./threads/RunService";

export type { LiveRun } from "./threads/RunService";

function assertEngineOptions(
  account: ResolvedAgentAccount["account"],
  options: RequestedEngineOptions,
): void {
  const driver = EngineRegistry.find(account.harnessId);
  const unsupported = driver ? unsupportedEngineOption(driver, options) : null;

  if (unsupported) throw unsupported;
}

export class ThreadError extends Error {
  constructor(
    message: string,
    readonly field?: "prompt" | "account" | "project" | "repository" | "context" | "attachment",
  ) {
    super(message);
  }
}

export class ThreadManager {
  private readonly attachments: AttachmentService;
  private readonly runs: RunService;
  private readonly queue = new PromptQueue();

  constructor(
    private readonly database: Database,
    dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly callbacks: ThreadCallbacks,
    coalescing?: Coalescing,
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
      coalescing,
      settled: (threadId, status) => this.settled(threadId, status),
    });
  }

  async start(command: StartTaskCommand): Promise<Task> {
    const snapshot = await this.database.snapshot();
    const project = snapshot.projects.find((item) => item.id === command.projectId);

    if (!project) throw new ThreadError("This Project no longer exists.", "project");
    const agent = await this.accounts.resolve(command.agentAccountId);

    assertEngineOptions(agent.account, {
      effort: command.effort,
      fastMode: command.fastMode,
      planMode: command.planMode ?? false,
      approvalMode: command.approvalMode,
    });

    const createdAt = new Date().toISOString();
    const task: Task = {
      id: randomUUID(),
      projectId: project.id,
      name: defaultTaskName,
      mode: command.mode,
      harnessId: agent.account.harnessId,
      agentAccountId: agent.account.id,
      model: command.model,
      effort: command.effort,
      fastMode: command.fastMode,
      approvalMode: command.approvalMode,
      planMode: command.planMode ?? false,
      workspaces: [],
      layout: defaultTaskLayout,
      lastActivityAt: createdAt,
      lastReadAt: createdAt,
      archivedAt: null,
    };

    const baseBranches = new Map(
      (command.baseBranches ?? []).map((item) => [item.repositoryId, item.branch] as const),
    );

    if (
      baseBranches.size !== (command.baseBranches ?? []).length ||
      [...baseBranches.keys()].some(
        (repositoryId) => !project.repositories.some((item) => item.id === repositoryId),
      )
    )
      throw new ThreadError("Choose one base branch per Repository of this Project.", "repository");

    await this.runs.reserve(
      task,
      project,
      agent,
      command.prompt,
      command.context,
      true,
      baseBranches,
    );

    return task;
  }

  async send(command: SendMessageCommand): Promise<MessageDelivery> {
    const threadId = command.threadId ?? command.taskId;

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

    try {
      if (!this.runs.busy(threadId)) {
        await this.begin(message.command, false);

        return "started";
      }

      if (!(await this.steer(message.command, "required")))
        throw new ThreadError("The agent can't take this message right now, so it stays queued.");

      return "steered";
    } catch (cause) {
      this.queue.restore(message, index, paused);

      throw cause;
    } finally {
      await this.callbacks.snapshotChanged();
    }
  }

  private async steer(
    command: SendMessageCommand,
    intent: "never" | "requested" | "required",
  ): Promise<boolean> {
    const { task, project, agent } = await this.resolve(command);

    if (
      intent === "required" &&
      !EngineRegistry.find(agent.account.harnessId)?.capabilities.turns.steer
    )
      throw new ThreadError("This agent can't take messages mid-response.");

    const skills = await this.runs.validate(task, project, agent, command.prompt, command.context);

    return (
      intent !== "never" &&
      this.runs.steer(command.threadId ?? task.id, project, command.prompt, command.context, skills)
    );
  }

  private async resolve(
    command: SendMessageCommand,
  ): Promise<{ task: Task; project: Project; agent: ResolvedAgentAccount }> {
    const snapshot = await this.database.snapshot();
    const task = snapshot.tasks.find((item) => item.id === command.taskId);
    const project = snapshot.projects.find((item) => item.id === task?.projectId);

    if (!task || !project) throw new ThreadError("This Task no longer exists.");
    await this.target(task.id, command.threadId);

    if (!task.harnessId)
      throw new ThreadError(
        "This historical Task contains terminal Sessions, not an agent thread. Start a new thread in its Project.",
        "account",
      );

    if (!task.agentAccountId)
      throw new ThreadError("This Task's agent account is unavailable.", "account");

    const agent = await this.accounts.resolve(task.agentAccountId);

    if (agent.account.harnessId !== task.harnessId)
      throw new ThreadError("This Task's agent account association is invalid.", "account");

    assertEngineOptions(agent.account, {
      effort: command.effort,
      fastMode: command.fastMode,
      planMode: command.planMode ?? false,
      approvalMode: command.approvalMode,
    });

    return {
      task: {
        ...task,
        model: command.model,
        effort: command.effort,
        fastMode: command.fastMode,
        approvalMode: command.approvalMode,
        planMode: command.planMode ?? false,
      },
      project,
      agent,
    };
  }

  private begin(command: SendMessageCommand, resume: boolean): Promise<void> {
    const threadId = command.threadId ?? command.taskId;

    return this.runs.claim(threadId, async () => {
      const { task, project, agent } = await this.resolve(command);

      await this.runs.reserve(
        task,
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

    try {
      await this.begin(message.command, true);
    } catch (cause) {
      this.queue.restore(message);

      if (!this.runs.busy(threadId)) {
        this.queue.pause(threadId);
        this.callbacks.reportError(cause);
      }

      await this.callbacks.snapshotChanged();
    }
  }

  async create(taskId: string): Promise<string> {
    if (this.runs.closing) throw new ThreadError("The local service is shutting down.");
    const task = (await this.database.snapshot()).tasks.find((item) => item.id === taskId);

    if (!task) throw new ThreadError("This Task no longer exists.");
    if (!task.harnessId)
      throw new ThreadError(
        "This historical Task contains terminal Sessions, not an agent thread. Start a new thread in its Project.",
        "account",
      );

    return this.database.createThread(taskId);
  }

  async target(taskId: string, threadId = taskId): Promise<string> {
    if ((await this.database.threadTask(threadId)) !== taskId)
      throw new ThreadError("This thread no longer belongs to the Task.");

    return threadId;
  }

  async replay(taskId: string, threadId = taskId, after = 0) {
    const task = (await this.database.snapshot()).tasks.find((item) => item.id === taskId);

    if (!task) throw new ThreadError("This Task no longer exists.");
    await this.target(taskId, threadId);
    const replay = await this.database.threadReplay(threadId, after);

    return { task, threadId, ...replay };
  }

  activity(): TaskActivity[] {
    return this.runs.activity();
  }

  // SAFETY: thread ids are unique across Tasks, so a run is found by its thread alone.
  cancel(threadId: string): Promise<void> {
    return this.runs.cancel(threadId);
  }

  async rewind(taskId: string, threadId: string, messageId: string): Promise<void> {
    const task = (await this.database.snapshot()).tasks.find((item) => item.id === taskId);

    if (!task) throw new ThreadError("This Task no longer exists.");
    if (!task.harnessId || !EngineRegistry.find(task.harnessId)?.capabilities.session.rewind)
      throw new ThreadError("This Task's harness doesn't support rewinding.");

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
    taskId: string,
    attachmentId: string,
  ): Promise<{ attachment: MessageAttachment; data: string }> {
    return this.attachments.attachmentContent(taskId, attachmentId);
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
