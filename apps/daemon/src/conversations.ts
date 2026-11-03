import { randomUUID } from "node:crypto";

import type { Database } from "@chef/database";
import {
  defaultThreadLayout,
  defaultThreadName,
  type ConversationStatus,
  type MessageAttachment,
  type Project,
  type PromptQueue as PromptQueueView,
  type Thread,
  type ThreadActivity,
} from "@chef/domain";
import type { MessageDelivery, SendMessageCommand, StartConversationCommand } from "@chef/protocol";

import { AgentAccountManager, type ResolvedAgentAccount } from "./agent-accounts";
import { runEngineTurn, type AgentImage } from "./agents";
import { AttachmentService } from "./conversations/AttachmentService";
import type { Coalescing } from "./conversations/EventProjector";
import { makeGenerate } from "./conversations/Generation";
import { PromptAssembler } from "./conversations/PromptAssembler";
import { PromptQueue } from "./conversations/PromptQueue";
import { RunService, type ConversationCallbacks } from "./conversations/RunService";
import { unsupportedEngineOption, type RequestedEngineOptions } from "./engines/EngineOptions";
import { EngineRegistry } from "./engines/EngineRegistry";

export type { LiveRun } from "./conversations/RunService";

function assertEngineOptions(
  account: ResolvedAgentAccount["account"],
  options: RequestedEngineOptions,
): void {
  const driver = EngineRegistry.find(account.harnessId);
  const unsupported = driver ? unsupportedEngineOption(driver, options) : null;

  if (unsupported) throw unsupported;
}

export class ConversationError extends Error {
  constructor(
    message: string,
    readonly field?: "prompt" | "account" | "project" | "repository" | "context" | "attachment",
  ) {
    super(message);
  }
}

export class ConversationManager {
  private readonly attachments: AttachmentService;
  private readonly runs: RunService;
  private readonly queue = new PromptQueue();

  constructor(
    private readonly database: Database,
    dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly callbacks: ConversationCallbacks,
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

  async start(command: StartConversationCommand): Promise<Thread> {
    const snapshot = await this.database.snapshot();
    const project = snapshot.projects.find((item) => item.id === command.projectId);

    if (!project) throw new ConversationError("This Project no longer exists.", "project");
    const agent = await this.accounts.resolve(command.agentAccountId);

    assertEngineOptions(agent.account, {
      effort: command.effort,
      fastMode: command.fastMode,
      planMode: command.planMode ?? false,
      approvalMode: command.approvalMode,
    });

    const createdAt = new Date().toISOString();
    const thread: Thread = {
      id: randomUUID(),
      projectId: project.id,
      name: defaultThreadName,
      mode: command.mode,
      harnessId: agent.account.harnessId,
      agentAccountId: agent.account.id,
      model: command.model,
      effort: command.effort,
      fastMode: command.fastMode,
      approvalMode: command.approvalMode,
      planMode: command.planMode ?? false,
      workspaces: [],
      layout: defaultThreadLayout,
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
      throw new ConversationError(
        "Choose one base branch per Repository of this Project.",
        "repository",
      );

    await this.runs.reserve(
      thread,
      project,
      agent,
      command.prompt,
      command.context,
      true,
      baseBranches,
    );

    return thread;
  }

  async send(command: SendMessageCommand): Promise<MessageDelivery> {
    if (!this.runs.busy(command.threadId)) {
      await this.begin(command, true);

      return "started";
    }

    if (await this.steer(command, command.delivery === "steer" ? "requested" : "never"))
      return "steered";

    this.queue.add(command, await this.attachments.stagedMetadata(command.context.attachmentIds));
    await this.callbacks.snapshotChanged();
    this.drainIfIdle(command.threadId);

    return "queued";
  }

  queues(): PromptQueueView[] {
    return this.queue.view();
  }

  async removeQueued(threadId: string, promptId: string): Promise<void> {
    if (!this.queue.take(threadId, promptId))
      throw new ConversationError("This queued message was already sent or removed.");

    await this.callbacks.snapshotChanged();
  }

  async moveQueued(threadId: string, promptId: string, toIndex: number): Promise<void> {
    const moved = this.queue.move(threadId, promptId, toIndex);

    if (moved === "missing")
      throw new ConversationError("This queued message was already sent or removed.");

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

    if (!taken) throw new ConversationError("This queued message was already sent or removed.");
    const { message, index, paused } = taken;

    try {
      if (!this.runs.busy(threadId)) {
        await this.begin(message.command, false);

        return "started";
      }

      if (!(await this.steer(message.command, "required")))
        throw new ConversationError(
          "The agent can't take this message right now, so it stays queued.",
        );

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
    const { thread, project, agent } = await this.resolve(command);

    if (
      intent === "required" &&
      !EngineRegistry.find(agent.account.harnessId)?.capabilities.turns.steer
    )
      throw new ConversationError("This agent can't take messages mid-response.");

    const skills = await this.runs.validate(
      thread,
      project,
      agent,
      command.prompt,
      command.context,
    );

    return (
      intent !== "never" &&
      this.runs.steer(thread.id, project, command.prompt, command.context, skills)
    );
  }

  private async resolve(
    command: SendMessageCommand,
  ): Promise<{ thread: Thread; project: Project; agent: ResolvedAgentAccount }> {
    const snapshot = await this.database.snapshot();
    const thread = snapshot.threads.find((item) => item.id === command.threadId);
    const project = snapshot.projects.find((item) => item.id === thread?.projectId);

    if (!thread || !project) throw new ConversationError("This Thread no longer exists.");
    if (!thread.harnessId)
      throw new ConversationError(
        "This historical Thread contains terminal Sessions, not an agent conversation. Start a new conversation in its Project.",
        "account",
      );

    if (!thread.agentAccountId)
      throw new ConversationError("This Thread's agent account is unavailable.", "account");

    const agent = await this.accounts.resolve(thread.agentAccountId);

    if (agent.account.harnessId !== thread.harnessId)
      throw new ConversationError("This Thread's agent account association is invalid.", "account");

    assertEngineOptions(agent.account, {
      effort: command.effort,
      fastMode: command.fastMode,
      planMode: command.planMode ?? false,
      approvalMode: command.approvalMode,
    });

    return {
      thread: {
        ...thread,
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
    return this.runs.claim(command.threadId, async () => {
      const { thread, project, agent } = await this.resolve(command);

      await this.runs.reserve(
        thread,
        project,
        agent,
        command.prompt,
        command.context,
        false,
        new Map(),
      );

      if (resume) this.queue.resume(command.threadId);
      await this.callbacks.snapshotChanged();
    });
  }

  private settled(threadId: string, status: ConversationStatus): void {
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

  async replay(threadId: string, after = 0) {
    const thread = (await this.database.snapshot()).threads.find((item) => item.id === threadId);

    if (!thread) throw new ConversationError("This Thread no longer exists.");
    const replay = await this.database.conversationReplay(threadId, after);

    return { thread, ...replay };
  }

  activity(): ThreadActivity[] {
    return this.runs.activity();
  }

  cancel(threadId: string): Promise<void> {
    return this.runs.cancel(threadId);
  }

  async rewind(threadId: string, messageId: string): Promise<void> {
    const thread = (await this.database.snapshot()).threads.find((item) => item.id === threadId);

    if (!thread) throw new ConversationError("This Thread no longer exists.");
    if (!thread.harnessId || !EngineRegistry.find(thread.harnessId)?.capabilities.session.rewind)
      throw new ConversationError("This Thread's harness doesn't support rewinding.");

    await this.runs.rewind(threadId, messageId);
  }

  async stop(threadId: string): Promise<void> {
    if (this.queue.clear(threadId)) await this.callbacks.snapshotChanged();
    await this.runs.stop(threadId, "The Thread is being deleted.");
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
    if (this.runs.closing) throw new ConversationError("The local service is shutting down.");

    return this.attachments.stageAttachment(input);
  }

  attachmentContent(
    threadId: string,
    attachmentId: string,
  ): Promise<{ attachment: MessageAttachment; data: string }> {
    return this.attachments.attachmentContent(threadId, attachmentId);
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
