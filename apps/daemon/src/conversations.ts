import { randomUUID } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import type { ConversationEventInput, Database } from "@chef/database";
import {
  type ConversationEvent,
  defaultThreadLayout,
  type Project,
  type Thread,
  type ThreadWorkspace,
} from "@chef/domain";
import type { SendMessageCommand, StartConversationCommand } from "@chef/protocol";
import { Effect, Schema } from "effect";

import { AgentAccountManager, type ResolvedAgentAccount } from "./agent-accounts";
import {
  runAgent,
  type AgentApprovalDecision,
  type AgentApprovalRequest,
  type AgentRequest,
} from "./agents";
import { attempt, runPromise } from "./errors";
import { inspectThreadCheckout, withWorktree } from "./threads";

export class ConversationError extends Error {
  constructor(
    message: string,
    readonly field?: "prompt" | "account" | "project" | "repository",
  ) {
    super(message);
  }
}

const Metadata = Schema.Struct({
  name: Schema.NonEmptyString.pipe(Schema.maxLength(100)),
  repositories: Schema.Array(
    Schema.Struct({ repositoryId: Schema.UUID, branch: Schema.NullOr(Schema.String) }),
  ),
});

const metadataSchema = {
  type: "object",
  additionalProperties: false,
  required: ["name", "repositories"],
  properties: {
    name: { type: "string", minLength: 1, maxLength: 100 },
    repositories: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["repositoryId", "branch"],
        properties: { repositoryId: { type: "string" }, branch: { type: ["string", "null"] } },
      },
    },
  },
};

type EventBody<T = ConversationEventInput> = T extends unknown
  ? Omit<T, "threadId" | "runId">
  : never;

/** Where and how a parent Run launches its delegated children: its own workspaces and rules. */
interface ChildLaunch {
  executable: string;
  environment: ResolvedAgentAccount["environment"];
  cwd: string;
  directories: string[];
  untrustedDirectories: readonly string[];
  protectedDirectories: readonly string[];
  context: string;
}

/**
 * Built-in tools a delegation may grant; anything else is refused before a child exists. A Set,
 * not an object: inherited keys such as `constructor` must never read as granted.
 */
const delegableTools: ReadonlySet<string> = new Set([
  "Read",
  "Grep",
  "Glob",
  "Bash",
  "Edit",
  "Write",
]);

/** A delegation that names no tools gets read-only access, never every tool. */
const readOnlyTools = ["Read", "Grep", "Glob"] as const;

const maxActiveChildren = 2;

/** Task and returned reply both stay well inside the 64 KiB protocol envelope. */
const delegationTaskLimit = 8000;
const delegationResultLimit = 8000;

interface PendingApproval {
  questions?: AgentApprovalRequest["questions"];
  resolve(result: AgentApprovalDecision): void;
}

interface LiveRun {
  id: string;
  thread: Thread;
  controller: AbortController;
  approvals: Map<string, PendingApproval>;
  finished: Promise<void>;
  /** The Thread's event order, shared by a top-level Run and its children. */
  events: Promise<void>;
  /** The delegating Run, for a child; children never delegate further. */
  parent?: LiveRun;
  children: Map<string, LiveRun>;
  ended: boolean;
}

interface ConversationCallbacks {
  publish(event: ConversationEvent): void;
  snapshotChanged(): Promise<void>;
  reportError(cause: unknown): void;
}

/** One durable run per Project-owned Thread, independent of renderer subscriptions. */
export class ConversationManager {
  private readonly runs = new Map<string, LiveRun>();
  private readonly reserving = new Set<string>();
  private closing = false;

  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly callbacks: ConversationCallbacks,
  ) {}

  async start(command: StartConversationCommand): Promise<Thread> {
    const snapshot = await this.database.snapshot();
    const project = snapshot.projects.find((item) => item.id === command.projectId);

    if (!project) throw new ConversationError("This Project no longer exists.", "project");
    const agent = await this.accounts.resolve(command.agentAccountId);
    const thread: Thread = {
      id: randomUUID(),
      projectId: project.id,
      name: "New thread",
      mode: command.mode,
      harnessId: agent.account.harnessId,
      agentAccountId: agent.account.id,
      workspaces: [],
      layout: defaultThreadLayout,
    };

    await this.reserve(thread, project, agent, command.prompt, command.repositoryIds, true);

    return thread;
  }

  async send(command: SendMessageCommand): Promise<void> {
    if (this.reserving.has(command.threadId) || this.runs.has(command.threadId))
      throw new ConversationError(
        "This Thread already has an active run. Wait for it to finish or stop it first.",
      );

    this.reserving.add(command.threadId);

    return runPromise(
      attempt(async () => {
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
          throw new ConversationError(
            "This Thread's agent account association is invalid.",
            "account",
          );

        await this.reserve(thread, project, agent, command.prompt, command.repositoryIds, false);
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            this.reserving.delete(command.threadId);
          }),
        ),
      ),
    );
  }

  async replay(threadId: string, after = 0) {
    const thread = (await this.database.snapshot()).threads.find((item) => item.id === threadId);

    if (!thread) throw new ConversationError("This Thread no longer exists.");
    const replay = await this.database.conversationReplay(threadId, after);

    return { thread, ...replay };
  }

  async cancel(threadId: string): Promise<void> {
    const run = this.runs.get(threadId);

    if (!run) throw new ConversationError("This Thread has no active run to stop.");
    run.controller.abort(new ConversationError("Run stopped by you."));

    for (const approval of run.approvals.values())
      approval.resolve({ decision: "deny", message: "The run was stopped.", interrupt: true });

    await run.finished;
  }

  async respond(
    threadId: string,
    approvalId: string,
    decision: "allow" | "deny",
    answers?: Readonly<Record<string, string>>,
  ): Promise<void> {
    const root = this.runs.get(threadId);
    // An approval belongs to the Run whose id prefixes it: the top-level Run or one of its children.
    const run =
      root &&
      [root, ...root.children.values()].find((item) => approvalId.startsWith(`${item.id}:`));

    const approval = run?.approvals.get(approvalId);

    if (!run || run.ended || run.controller.signal.aborted || !approval)
      throw new ConversationError(
        "This approval belongs to a stopped or completed run and can no longer be answered.",
      );

    if (
      decision === "allow" &&
      approval.questions?.some(
        (question) =>
          !answers || !Object.hasOwn(answers, question.id) || !answers[question.id]?.trim(),
      )
    )
      throw new ConversationError("Answer each question before continuing.");

    run.approvals.delete(approvalId);

    await runPromise(
      attempt(async () => {
        await this.emit(run, [
          { type: "approval-resolved", approvalId, decision },
          {
            type: "run-status",
            status: run.approvals.size ? "awaiting-approval" : "running",
            message: null,
          },
        ]);

        approval.resolve(
          decision === "allow"
            ? { decision: "allow", answers }
            : { decision: "deny", message: "The user denied this request." },
        );
      }).pipe(
        Effect.tapError((cause) =>
          Effect.sync(() => {
            approval.resolve({
              decision: "deny",
              message: "Chef could not save this approval.",
              interrupt: true,
            });

            run.controller.abort(cause);
          }),
        ),
      ),
    );
  }

  async close(): Promise<void> {
    this.closing = true;
    await Promise.allSettled(
      [...this.runs.values()].map(async (run) => {
        run.controller.abort(new ConversationError("The local service is shutting down."));

        for (const approval of run.approvals.values())
          approval.resolve({
            decision: "deny",
            message: "The local service is shutting down.",
            interrupt: true,
          });

        await run.finished;
      }),
    );
  }

  private async reserve(
    thread: Thread,
    project: Project,
    agent: ResolvedAgentAccount,
    prompt: string,
    repositoryIds: readonly string[],
    create: boolean,
  ): Promise<void> {
    if (this.closing) throw new ConversationError("The local service is shutting down.");
    if (!prompt.trim())
      throw new ConversationError("Enter a prompt to start the conversation.", "prompt");

    if (
      new Set(repositoryIds).size !== repositoryIds.length ||
      repositoryIds.some((id) => !project.repositories.some((repository) => repository.id === id))
    )
      throw new ConversationError("Mention Repositories belonging to this Project.", "repository");

    const reservation = Promise.withResolvers<void>();
    const run: LiveRun = {
      id: randomUUID(),
      thread,
      controller: new AbortController(),
      approvals: new Map(),
      finished: reservation.promise,
      events: Promise.resolve(),
      children: new Map(),
      ended: false,
    };

    const events = await this.database.beginConversationRun(thread, run.id, prompt, create);
    this.runs.set(thread.id, run);

    for (const event of events) this.callbacks.publish(event);
    void this.execute(run, project, agent, prompt, repositoryIds)
      .then(reservation.resolve, reservation.reject)
      .finally(() => {
        run.ended = true;

        if (this.runs.get(thread.id) === run) this.runs.delete(thread.id);
      });

    void run.finished.catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  /**
   * Runs `work` in the Thread's event order: parent and child events never interleave a sequence.
   * One Run's failed write never rejects the shared order, so a failing child cannot keep its
   * siblings or its parent from recording their final status.
   */
  private serialize<T>(run: LiveRun, work: () => Promise<T>): Promise<T> {
    const root = run.parent ?? run;
    const operation = root.events.then(work);
    root.events = operation.then(
      () => undefined,
      () => undefined,
    );

    return operation;
  }

  private emit(run: LiveRun, events: readonly EventBody[]): Promise<void> {
    return this.serialize(run, async () => {
      const committed: ConversationEvent[] = [];

      for (const event of events)
        committed.push(
          await this.database.appendConversationEvent({
            ...event,
            threadId: run.thread.id,
            runId: run.id,
          }),
        );

      for (const event of committed) this.callbacks.publish(event);
    });
  }

  private permission(run: LiveRun): AgentRequest["onApproval"] {
    return async ({ toolName, input, signal, callId, questions }) => {
      if (run.controller.signal.aborted || signal.aborted)
        return { decision: "deny", message: "This run has stopped.", interrupt: true };

      const approvalId = `${run.id}:${randomUUID()}`;
      const pending = Promise.withResolvers<AgentApprovalDecision>();

      const approval: PendingApproval = { questions, resolve: pending.resolve };
      run.approvals.set(approvalId, approval);
      let withdrawn = false;
      const abort = () => {
        withdrawn = run.approvals.delete(approvalId) || withdrawn;
        pending.resolve({
          decision: "deny",
          message: "This request was interrupted.",
          interrupt: true,
        });
      };

      signal.addEventListener("abort", abort, { once: true });
      run.controller.signal.addEventListener("abort", abort, { once: true });

      return runPromise(
        attempt(async () => {
          await this.emit(run, [
            {
              type: "approval-requested",
              approvalId,
              toolName,
              callId: callId && callId.length <= 256 ? callId : undefined,
              input,
              questions,
            },
            {
              type: "run-status",
              status: "awaiting-approval",
              message: "The agent needs your decision before continuing.",
            },
          ]);

          const result = await pending.promise;

          if (withdrawn && !run.controller.signal.aborted && !run.ended)
            await this.emit(run, [
              { type: "approval-resolved", approvalId, decision: "deny" },
              {
                type: "run-status",
                status: run.approvals.size ? "awaiting-approval" : "running",
                message: null,
              },
            ]);

          return result;
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              signal.removeEventListener("abort", abort);
              run.controller.signal.removeEventListener("abort", abort);
              run.approvals.delete(approvalId);
            }),
          ),
        ),
      );
    };
  }

  private async execute(
    run: LiveRun,
    project: Project,
    agent: ResolvedAgentAccount,
    prompt: string,
    repositoryIds: readonly string[],
  ): Promise<void> {
    let assistantStarted = false;
    const messageId = randomUUID();

    return runPromise(
      attempt(async () => {
        const directory = join(this.dataDirectory, "conversations", run.thread.id);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const cwd = await realpath(directory);
        const metadata = await runAgent({
          harnessId: agent.account.harnessId,
          executable: agent.executable,
          environment: agent.environment,
          cwd,
          directories: [],
          untrustedDirectories: [
            cwd,
            ...project.repositories.map((repository) => repository.repositoryPath),
            ...run.thread.workspaces.map((workspace) => workspace.workspacePath),
          ],
          resume: null,
          signal: run.controller.signal,
          schema: metadataSchema,
          onUsage: (report, sessionId) =>
            this.emit(run, [{ type: "run-usage", phase: "metadata", sessionId, report }]),
          onApproval: this.permission(run),
          prompt: `Generate a short descriptive conversation name and a repository plan for the user's request. Select only genuinely implicated Repository IDs from the Project registry. Explicit selectedRepositoryIds must all be included and no others. With no mentions, inspect the Project context in this JSON and select only repositories the request needs; a general conversation can need none. For worktree mode, propose a meaningful new valid Git branch per newly implicated repository (never HEAD or an existing branch). Existing workspaces keep their branch. Return only the structured result; do not execute tools or modify files.\nCHEF_METADATA_REQUEST\n${JSON.stringify({ project: { id: project.id, name: project.name, repositories: project.repositories.map((repository) => ({ id: repository.id, name: repository.name, repositoryPath: repository.repositoryPath })) }, selectedRepositoryIds: repositoryIds, mode: run.thread.mode, existingWorkspaces: run.thread.workspaces, prompt })}`,
        });

        const plan = Schema.decodeUnknownSync(Metadata)(metadata.structuredOutput);
        const plannedIds = plan.repositories.map((repository) => repository.repositoryId);

        if (
          !plan.name.trim() ||
          new Set(plannedIds).size !== plannedIds.length ||
          plannedIds.some(
            (id) => !project.repositories.some((repository) => repository.id === id),
          ) ||
          (repositoryIds.length > 0 &&
            (plannedIds.length !== repositoryIds.length ||
              repositoryIds.some((id) => !plannedIds.includes(id))))
        )
          throw new ConversationError(
            "Claude Code returned a repository plan outside this Project or its mentions. Send a follow-up to try again.",
          );

        const prepared: ThreadWorkspace[] = [...run.thread.workspaces];
        const newRepositories = plan.repositories.filter(
          (item) => !prepared.some((workspace) => workspace.repositoryId === item.repositoryId),
        );

        const acquire = async (index: number): Promise<void> => {
          run.controller.signal.throwIfAborted();
          const selected = newRepositories[index];

          if (!selected) {
            run.thread = {
              ...run.thread,
              name: run.thread.name === "New thread" ? plan.name.trim() : run.thread.name,
              workspaces: prepared,
            };

            await this.database.updateThread(run.thread);

            return;
          }

          const repository = project.repositories.find(
            (item) => item.id === selected.repositoryId,
          )!;

          if (run.thread.mode === "checkout") {
            prepared.push({
              repositoryId: repository.id,
              ...(await inspectThreadCheckout(repository.repositoryPath, run.controller.signal)),
            });

            await acquire(index + 1);
          } else {
            if (!selected.branch?.trim())
              throw new ConversationError(
                "Claude Code did not generate a valid worktree branch. Send a follow-up to try again.",
              );

            await withWorktree(
              repository,
              selected.branch.trim(),
              join(this.dataDirectory, "worktrees"),
              async (workspace) => {
                prepared.push(workspace);
                await acquire(index + 1);
              },
              run.controller.signal,
            );
          }
        };

        await acquire(0);
        await this.callbacks.snapshotChanged();
        const paths: string[] = [];

        for (const workspace of run.thread.workspaces) {
          const inspected = await inspectThreadCheckout(
            workspace.workspacePath,
            run.controller.signal,
          );

          if (inspected.workspacePath !== workspace.workspacePath)
            throw new ConversationError(
              "A Thread workspace moved or was redirected. Restore its original path before continuing.",
            );

          paths.push(workspace.workspacePath);
        }

        // The harness starts in a Thread workspace: a native session resumes only in the directory
        // it was created in, so a stored session keeps its own (sessions recorded before this had
        // the Chef conversation directory). A new session starts in the first prepared workspace,
        // else, without any workspace, in the conversation directory.
        const session = await this.database.conversationSession(run.thread.id);
        const workingDirectory = session
          ? (session.cwd ?? cwd)
          : (run.thread.workspaces[0]?.workspacePath ?? cwd);

        if (workingDirectory !== cwd && !paths.includes(workingDirectory))
          throw new ConversationError(
            "This conversation's working directory is no longer one of its workspaces. Restore it before continuing.",
          );

        const current = run.thread.workspaces.find(
          (workspace) => workspace.workspacePath === workingDirectory,
        );

        const directories = paths.filter((path) => path !== workingDirectory);
        const protectedDirectories =
          run.thread.mode === "worktree"
            ? project.repositories.map((repository) => repository.repositoryPath)
            : [];

        const untrustedDirectories = [
          cwd,
          ...project.repositories.map((repository) => repository.repositoryPath),
          ...paths,
        ];

        const context = `Project context supplied by Chef (authoritative registry; never invent repository paths):\n${JSON.stringify({ projectId: project.id, projectName: project.name, mode: run.thread.mode, workingDirectory: { path: workingDirectory, repositoryId: current?.repositoryId ?? null }, repositories: project.repositories.map((repository) => ({ id: repository.id, name: repository.name, checkoutPath: repository.repositoryPath, workspacePath: run.thread.workspaces.find((workspace) => workspace.repositoryId === repository.id)?.workspacePath ?? null })), activeRepositoryIds: plannedIds })}\nYour current working directory is ${current ? "the workspace of the Repository with id workingDirectory.repositoryId" : "a Chef conversation directory, not a Repository"}; every other Repository is only at its listed workspacePath, so address it by that path. Only operate in the listed non-null workspace paths. In worktree mode never change a Repository's original checkout. Ask for normal tool approvals when required.`;

        await this.emit(run, [{ type: "run-status", status: "running", message: null }]);
        await runAgent({
          harnessId: agent.account.harnessId,
          executable: agent.executable,
          environment: agent.environment,
          cwd: workingDirectory,
          directories,
          untrustedDirectories,
          resume: session?.sessionId ?? null,
          signal: run.controller.signal,
          protectedDirectories,
          onUsage: (report, sessionId) =>
            this.emit(run, [{ type: "run-usage", phase: "response", sessionId, report }]),
          onToolActivity: (activity) => this.emit(run, [{ type: "tool-activity", ...activity }]),
          onApproval: this.permission(run),
          delegate:
            agent.account.harnessId === "claude"
              ? this.delegation(run, {
                  executable: agent.executable,
                  environment: agent.environment,
                  cwd: workingDirectory,
                  directories,
                  untrustedDirectories,
                  protectedDirectories,
                  context,
                })
              : undefined,
          onSession: (id) =>
            this.database.setConversationSession(run.thread.id, id, workingDirectory),
          prompt: `${context}${agent.account.harnessId === "claude" ? "\nTo hand a self-contained task to a supervised child run, use only Chef's delegate tool." : ""}\n\nUser prompt:\n${prompt}`,
          onText: async (text) => {
            if (!text) return;
            if (!assistantStarted) {
              await this.emit(run, [{ type: "message-start", messageId, role: "assistant" }]);
              assistantStarted = true;
            }

            for (let offset = 0; offset < text.length; offset += 16384)
              await this.emit(run, [
                { type: "message-delta", messageId, text: text.slice(offset, offset + 16384) },
              ]);
          },
        });

        // A parent's turn ends only after its delegated children have ended.
        await Promise.allSettled([...run.children.values()].map((child) => child.finished));

        if (assistantStarted) await this.emit(run, [{ type: "message-end", messageId }]);
        await this.emit(run, [{ type: "run-status", status: "completed", message: null }]);
      }).pipe(
        Effect.catchAll((cause) =>
          attempt(async () => {
            await Promise.allSettled([...run.children.values()].map((child) => child.finished));

            await this.emit(run, [
              ...(assistantStarted ? [{ type: "message-end" as const, messageId }] : []),
              {
                type: "run-status",
                status: run.controller.signal.aborted
                  ? this.closing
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

  /** Describe delegation neutrally; only the adapter owns its native tool registration. */
  private delegation(parent: LiveRun, launch: ChildLaunch): NonNullable<AgentRequest["delegate"]> {
    return {
      description: `Delegate a self-contained task to a child run that Chef supervises; the user approves each delegation. The child works in the same workspaces with the same approvals. tools defaults to read-only (${readOnlyTools.join(", ")}) and may only list ${[...delegableTools].join(", ")}. At most ${maxActiveChildren} children run at once, and children cannot delegate. Returns the child's final answer.`,
      run: (task, tools, signal) =>
        this.delegate(parent, launch, task, tools ?? readOnlyTools, signal),
    };
  }

  /**
   * Runs one delegated child through the same Run lifecycle as its parent. Refusals return before
   * any row or process exists; the concurrency slot is taken before the first await, so parallel
   * tool calls cannot exceed it.
   */
  private async delegate(
    parent: LiveRun,
    launch: ChildLaunch,
    task: string,
    tools: readonly string[],
    signal: AbortSignal | undefined,
  ): Promise<{ text: string; isError: boolean }> {
    const refuse = (text: string) => ({ text, isError: true });

    if (parent.ended || parent.controller.signal.aborted)
      return refuse("The delegating run has stopped.");

    if (!task.trim() || task.length > delegationTaskLimit)
      return refuse(`Describe the delegated task in 1 to ${delegationTaskLimit} characters.`);

    const refusedTools = tools.filter((name) => !delegableTools.has(name));

    if (refusedTools.length || new Set(tools).size !== tools.length)
      return refuse(
        `Delegated runs may only use ${[...delegableTools].join(", ")}, each once. Refused: ${refusedTools.join(", ") || "duplicate tools"}.`,
      );

    if ([...parent.children.values()].filter((item) => !item.ended).length >= maxActiveChildren)
      return refuse(
        `At most ${maxActiveChildren} delegated runs can be active at once. Wait for one to finish, then delegate again.`,
      );

    const finished = Promise.withResolvers<void>();
    const child: LiveRun = {
      id: randomUUID(),
      thread: parent.thread,
      controller: new AbortController(),
      approvals: new Map(),
      finished: finished.promise,
      events: Promise.resolve(),
      parent,
      children: new Map(),
      ended: false,
    };

    parent.children.set(child.id, child);
    // Stopping the parent, or the parent's tool call, stops the child.
    const stop = () => child.controller.abort(new ConversationError("The delegating run stopped."));
    parent.controller.signal.addEventListener("abort", stop, { once: true });
    signal?.addEventListener("abort", stop, { once: true });
    const messageId = randomUUID();
    let recorded = false;
    let started = false;
    let reply = "";

    return runPromise(
      attempt(async () => {
        await this.serialize(child, async () => {
          const events = await this.database.beginChildRun(
            child.thread.id,
            parent.id,
            child.id,
            task,
            tools,
          );

          recorded = true;

          for (const event of events) this.callbacks.publish(event);
        });

        // A fresh native session: a child never resumes or records the Thread's session.
        await runAgent({
          harnessId: parent.thread.harnessId!,
          executable: launch.executable,
          environment: launch.environment,
          cwd: launch.cwd,
          directories: launch.directories,
          untrustedDirectories: launch.untrustedDirectories,
          protectedDirectories: launch.protectedDirectories,
          resume: null,
          signal: child.controller.signal,
          onUsage: (report, sessionId) =>
            this.emit(child, [{ type: "run-usage", phase: "delegation", sessionId, report }]),
          onToolActivity: (activity) => this.emit(child, [{ type: "tool-activity", ...activity }]),
          onApproval: this.permission(child),
          tools,
          prompt: `${launch.context}\nYou are a child run delegated by Chef. Complete only this task and reply with your result.\n\nDelegated task:\n${task}`,
          onText: async (text) => {
            if (!text) return;
            if (!started) {
              await this.emit(child, [{ type: "message-start", messageId, role: "assistant" }]);
              started = true;
            }

            // Only the returned part stays in memory; the durable stream keeps the whole reply.
            if (reply.length < delegationResultLimit)
              reply += text.slice(0, delegationResultLimit - reply.length);

            for (let offset = 0; offset < text.length; offset += 16384)
              await this.emit(child, [
                { type: "message-delta", messageId, text: text.slice(offset, offset + 16384) },
              ]);
          },
        });

        if (started) await this.emit(child, [{ type: "message-end", messageId }]);
        await this.emit(child, [{ type: "run-status", status: "completed", message: null }]);

        return {
          text:
            reply.slice(0, delegationResultLimit) || "The delegated run finished without a reply.",
          isError: false,
        };
      }).pipe(
        Effect.catchAll((cause) => {
          const message = (
            cause instanceof Error ? cause.message : "The delegated run stopped unexpectedly."
          ).slice(0, 4096);

          if (!recorded) return Effect.succeed(refuse(message));
          const status = child.controller.signal.aborted
            ? this.closing
              ? "interrupted"
              : "cancelled"
            : "failed";

          return attempt(() =>
            this.emit(child, [
              ...(started ? [{ type: "message-end" as const, messageId }] : []),
              { type: "run-status", status, message },
            ]),
          ).pipe(Effect.ignore, Effect.as(refuse(`The delegated run ${status}: ${message}`)));
        }),
        Effect.ensuring(
          Effect.sync(() => {
            child.ended = true;
            parent.controller.signal.removeEventListener("abort", stop);
            signal?.removeEventListener("abort", stop);
            parent.children.delete(child.id);
            finished.resolve();
          }),
        ),
      ),
    );
  }
}
