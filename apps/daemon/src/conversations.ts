import { randomUUID } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import type { CanUseTool, PermissionResult } from "@anthropic-ai/claude-agent-sdk";
import type { ConversationEventInput, Database } from "@chef/database";
import {
  ApprovalQuestion,
  type ConversationEvent,
  type Project,
  type Thread,
  type ThreadWorkspace,
} from "@chef/domain";
import type { SendMessageCommand, StartConversationCommand } from "@chef/protocol";
import { Effect, Schema } from "effect";

import { runClaude, type ClaudeToolInput } from "./claude";
import { attempt, runPromise } from "./errors";
import { discoverHarnesses, harnessStatus, type DiscoveredHarness } from "./harnesses";
import { inspectThreadCheckout, withWorktree } from "./threads";

export class ConversationError extends Error {
  constructor(
    message: string,
    readonly field?: "prompt" | "harness" | "project" | "repository",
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

interface PendingApproval {
  toolName: string;
  input: ClaudeToolInput;
  questions?: readonly ApprovalQuestion[];
  resolve(result: PermissionResult): void;
}

interface LiveRun {
  id: string;
  thread: Thread;
  controller: AbortController;
  approvals: Map<string, PendingApproval>;
  finished: Promise<void>;
  events: Promise<void>;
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
    private readonly callbacks: ConversationCallbacks,
  ) {}

  async harnesses() {
    return (await discoverHarnesses()).map(harnessStatus);
  }

  async start(command: StartConversationCommand): Promise<Thread> {
    const snapshot = await this.database.snapshot();
    const project = snapshot.projects.find((item) => item.id === command.projectId);

    if (!project) throw new ConversationError("This Project no longer exists.", "project");
    const harness = await this.harness(command.harnessId);
    const thread: Thread = {
      id: randomUUID(),
      projectId: project.id,
      name: "New thread",
      mode: command.mode,
      harnessId: command.harnessId,
      workspaces: [],
    };

    await this.reserve(thread, project, harness, command.prompt, command.repositoryIds, true);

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
            "harness",
          );

        const harness = await this.harness(thread.harnessId);
        await this.reserve(thread, project, harness, command.prompt, command.repositoryIds, false);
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
      approval.resolve({ behavior: "deny", message: "The run was stopped.", interrupt: true });

    await run.finished;
  }

  async respond(
    threadId: string,
    approvalId: string,
    decision: "allow" | "deny",
    answers?: Readonly<Record<string, string>>,
  ): Promise<void> {
    const run = this.runs.get(threadId);
    const approval = run?.approvals.get(approvalId);

    if (!run || run.controller.signal.aborted || !approval || !approvalId.startsWith(`${run.id}:`))
      throw new ConversationError(
        "This approval belongs to a stopped or completed run and can no longer be answered.",
      );

    if (
      decision === "allow" &&
      approval.questions?.some((question) => !answers?.[question.question]?.trim())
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
            ? {
                behavior: "allow",
                updatedInput:
                  approval.toolName === "AskUserQuestion"
                    ? { ...approval.input, answers }
                    : approval.input,
              }
            : { behavior: "deny", message: "The user denied this request." },
        );
      }).pipe(
        Effect.tapError((cause) =>
          Effect.sync(() => {
            approval.resolve({
              behavior: "deny",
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
            behavior: "deny",
            message: "The local service is shutting down.",
            interrupt: true,
          });

        await run.finished;
      }),
    );
  }

  private async harness(id: string): Promise<DiscoveredHarness> {
    if (this.closing) throw new ConversationError("The local service is shutting down.");
    const harness = (await discoverHarnesses()).find((item) => item.id === id);

    if (!harness?.available || !harness.executable)
      throw new ConversationError(harness?.message ?? "Choose an available harness.", "harness");

    return harness;
  }

  private async reserve(
    thread: Thread,
    project: Project,
    harness: DiscoveredHarness,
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
    };

    const events = await this.database.beginConversationRun(thread, run.id, prompt, create);
    this.runs.set(thread.id, run);

    for (const event of events) this.callbacks.publish(event);
    void this.execute(run, project, harness, prompt, repositoryIds)
      .then(reservation.resolve, reservation.reject)
      .finally(() => {
        if (this.runs.get(thread.id) === run) this.runs.delete(thread.id);
      });

    void run.finished.catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  private emit(run: LiveRun, events: readonly EventBody[]): Promise<void> {
    const operation = run.events.then(async () => {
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

    run.events = operation;

    return operation;
  }

  private permission(run: LiveRun): CanUseTool {
    return async (toolName, input, options) => {
      if (run.controller.signal.aborted || options.signal.aborted)
        return { behavior: "deny", message: "This run has stopped.", interrupt: true };

      const approvalId = `${run.id}:${randomUUID()}`;
      const pending = Promise.withResolvers<PermissionResult>();
      const questions =
        toolName === "AskUserQuestion"
          ? Schema.decodeUnknownSync(Schema.Array(ApprovalQuestion))(input.questions)
          : undefined;

      const approval: PendingApproval = { toolName, input, questions, resolve: pending.resolve };
      run.approvals.set(approvalId, approval);
      const abort = () =>
        pending.resolve({
          behavior: "deny",
          message: "This request was interrupted.",
          interrupt: true,
        });

      options.signal.addEventListener("abort", abort, { once: true });
      run.controller.signal.addEventListener("abort", abort, { once: true });

      return runPromise(
        attempt(async () => {
          await this.emit(run, [
            {
              type: "approval-requested",
              approvalId,
              toolName,
              input: JSON.stringify(input),
              questions,
            },
            {
              type: "run-status",
              status: "awaiting-approval",
              message: "Claude Code needs your decision before continuing.",
            },
          ]);

          return await pending.promise;
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              options.signal.removeEventListener("abort", abort);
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
    harness: DiscoveredHarness,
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
        const metadata = await runClaude({
          executable: harness.executable!,
          cwd,
          directories: [],
          resume: null,
          signal: run.controller.signal,
          schema: metadataSchema,
          canUseTool: this.permission(run),
          prompt: `Generate a short descriptive conversation name and a repository plan for the user's request. Select only genuinely implicated Repository IDs from the Project registry. Explicit selectedRepositoryIds must all be included and no others. With no mentions, inspect the Project context in this JSON and select only repositories the request needs; a general conversation can need none. For worktree mode, propose a meaningful new valid Git branch per newly implicated repository (never HEAD or an existing branch). Existing workspaces keep their branch. Return only the structured result; do not execute tools or modify files.\nCHEF_METADATA_REQUEST\n${JSON.stringify({ project: { id: project.id, name: project.name, repositories: project.repositories.map((repository) => ({ id: repository.id, name: repository.name, repositoryPath: repository.repositoryPath })) }, selectedRepositoryIds: repositoryIds, mode: run.thread.mode, existingWorkspaces: run.thread.workspaces, prompt })}`,
        });

        const plan = Schema.decodeUnknownSync(Metadata)(metadata.structured_output);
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

        await this.emit(run, [{ type: "run-status", status: "running", message: null }]);
        await runClaude({
          executable: harness.executable!,
          cwd: workingDirectory,
          directories: paths.filter((path) => path !== workingDirectory),
          resume: session?.sessionId ?? null,
          signal: run.controller.signal,
          protectedDirectories:
            run.thread.mode === "worktree"
              ? project.repositories.map((repository) => repository.repositoryPath)
              : [],
          canUseTool: this.permission(run),
          onSession: (id) =>
            this.database.setConversationSession(run.thread.id, id, workingDirectory),
          prompt: `Project context supplied by Chef (authoritative registry; never invent repository paths):\n${JSON.stringify({ projectId: project.id, projectName: project.name, mode: run.thread.mode, workingDirectory: { path: workingDirectory, repositoryId: current?.repositoryId ?? null }, repositories: project.repositories.map((repository) => ({ id: repository.id, name: repository.name, checkoutPath: repository.repositoryPath, workspacePath: run.thread.workspaces.find((workspace) => workspace.repositoryId === repository.id)?.workspacePath ?? null })), activeRepositoryIds: plannedIds })}\nYour current working directory is ${current ? "the workspace of the Repository with id workingDirectory.repositoryId" : "a Chef conversation directory, not a Repository"}; every other Repository is only at its listed workspacePath, so address it by that path. Only operate in the listed non-null workspace paths. In worktree mode never change a Repository's original checkout. Ask for normal tool approvals when required.\n\nUser prompt:\n${prompt}`,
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

        if (assistantStarted) await this.emit(run, [{ type: "message-end", messageId }]);
        await this.emit(run, [{ type: "run-status", status: "completed", message: null }]);
      }).pipe(
        Effect.catchAll((cause) =>
          attempt(async () => {
            if (assistantStarted) await this.emit(run, [{ type: "message-end", messageId }]);
            await this.emit(run, [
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
}
