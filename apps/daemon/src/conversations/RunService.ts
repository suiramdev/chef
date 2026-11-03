import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import { AttachmentUnavailableError, ConversationRewindError, type Database } from "@chef/database";
import {
  type ConversationEvent,
  type ConversationStatus,
  defaultThreadName,
  type MessageContext,
  mentionedRepositoryId,
  type Project,
  type Thread,
  type ThreadActivity,
  type ThreadWorkspace,
} from "@chef/domain";
import type { PromptContext } from "@chef/protocol";
import { Effect, Schema } from "effect";

import type { ResolvedAgentAccount } from "../agent-accounts";
import type { runEngineTurn } from "../agents";
import type { ApprovalScope } from "../approval-rules";
import { ConversationError } from "../conversations";
import type { EngineSession } from "../engines/Engine";
import { EngineRegistry } from "../engines/EngineRegistry";
import { attempt, runPromise } from "../errors";
import { resolveSkill, type LocatedSkill } from "../prompt-context";
import { inspectThreadCheckout, projectBaseBranch, withWorktree } from "../threads";
import { ApprovalBroker, type ApprovalRun } from "./ApprovalBroker";
import type { AttachmentService } from "./AttachmentService";
import { DelegationService } from "./DelegationService";
import {
  makeEventProjector,
  type Coalescing,
  type EventBody,
  type EventProjector,
  type Reply,
} from "./EventProjector";
import type { Generate } from "./Generation";
import type { PromptAssembler } from "./PromptAssembler";

const Title = Schema.Struct({
  title: Schema.NonEmptyString.check(Schema.isMaxLength(100)),
  branch: Schema.String.check(Schema.isMaxLength(100)),
});

const titleSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "branch"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: 100 },
    branch: {
      type: "string",
      maxLength: 100,
      description: "Short kebab-case English slug naming the code change, distinct from the title.",
    },
  },
};

const activeRunMessage =
  "This chat already has an active run. Wait for it to finish or stop it first.";

export interface LiveRun extends ApprovalRun<LiveRun> {
  finished: Promise<void>;
  events: Promise<void>;
  parent?: LiveRun;
  children: Map<string, LiveRun>;
  status: ConversationStatus;
  readonly conversationId: string;
  steering?: { session: EngineSession; projector: EventProjector };
}

export interface ConversationCallbacks {
  publish(event: ConversationEvent, conversationId: string): void;
  snapshotChanged(): Promise<void>;
  reportError(cause: unknown): void;
}

export interface RunServiceDependencies {
  readonly database: Database;
  readonly dataDirectory: string;
  readonly callbacks: ConversationCallbacks;
  readonly generate: Generate;
  readonly attachments: AttachmentService;
  readonly prompts: PromptAssembler;
  readonly runTurn: typeof runEngineTurn;
  readonly coalescing?: Coalescing;
  readonly settled?: (conversationId: string, status: ConversationStatus) => void;
}

export class RunService {
  private readonly runs = new Map<string, LiveRun>();
  private readonly reserving = new Set<string>();
  // SAFETY: chats of one Thread share its workspaces, so they may run in parallel; only workspace preparation is serialized per Thread.
  private readonly preparing = new Map<string, Promise<void>>();
  private stopping = false;
  private readonly database: Database;
  private readonly dataDirectory: string;
  private readonly callbacks: ConversationCallbacks;
  private readonly generate: Generate;
  private readonly attachments: AttachmentService;
  private readonly prompts: PromptAssembler;
  private readonly runTurn: typeof runEngineTurn;
  private readonly coalescing?: Coalescing;
  private readonly settled?: (conversationId: string, status: ConversationStatus) => void;
  private readonly approvals: ApprovalBroker<LiveRun>;
  private readonly delegations: DelegationService;

  constructor(dependencies: RunServiceDependencies) {
    this.database = dependencies.database;
    this.dataDirectory = dependencies.dataDirectory;
    this.callbacks = dependencies.callbacks;
    this.generate = dependencies.generate;
    this.attachments = dependencies.attachments;
    this.prompts = dependencies.prompts;
    this.runTurn = dependencies.runTurn;
    this.coalescing = dependencies.coalescing;
    this.settled = dependencies.settled;

    this.approvals = new ApprovalBroker({
      database: this.database,
      run: (conversationId) => this.runs.get(conversationId),
      emit: (run, events) => this.emit(run, events),
      snapshotChanged: () => this.callbacks.snapshotChanged(),
    });

    this.delegations = new DelegationService({
      database: this.database,
      coalescing: this.coalescing,
      runTurn: this.runTurn,
      closing: () => this.stopping,
      permission: (run, policy) => this.approvals.permission(run, policy),
      emit: (run, events) => this.emit(run, events),
      serialize: (run, work) => this.serialize(run, work),
      track: (run, update) => this.track(run, update),
      publish: (event, conversationId) => this.callbacks.publish(event, conversationId),
      reportError: (cause) => this.callbacks.reportError(cause),
    });
  }

  get closing(): boolean {
    return this.stopping;
  }

  busy(conversationId: string): boolean {
    return this.reserving.has(conversationId) || this.runs.has(conversationId);
  }

  async claim<T>(conversationId: string, work: () => Promise<T>): Promise<T> {
    if (this.busy(conversationId)) throw new ConversationError(activeRunMessage);

    this.reserving.add(conversationId);

    return runPromise(
      attempt(work).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            this.reserving.delete(conversationId);
          }),
        ),
      ),
    );
  }

  activity(): ThreadActivity[] {
    return [...this.runs.values()].flatMap((run) => {
      const status = this.activityOf(run);

      return status
        ? [{ threadId: run.thread.id, conversationId: run.conversationId, status }]
        : [];
    });
  }

  async cancel(conversationId: string): Promise<void> {
    if (!this.runs.has(conversationId))
      throw new ConversationError("This chat has no active run to stop.");

    await this.stop(conversationId, "Run stopped by you.");
  }

  async stop(conversationId: string, reason: string): Promise<void> {
    const run = this.runs.get(conversationId);

    if (!run) return;
    run.controller.abort(new ConversationError(reason));

    for (const approval of run.approvals.values())
      approval.resolve({ decision: "deny", message: "The run was stopped.", interrupt: true });

    await run.finished;
  }

  async rewind(conversationId: string, messageId: string): Promise<void> {
    if (this.stopping) throw new ConversationError("The local service is shutting down.");

    const rewound = await this.claim(conversationId, () =>
      this.database.rewindConversation(conversationId, messageId).catch((cause: unknown) => {
        throw cause instanceof ConversationRewindError
          ? new ConversationError(cause.message)
          : cause;
      }),
    );

    this.callbacks.publish(rewound, conversationId);
  }

  respond(
    conversationId: string,
    approvalId: string,
    decision: "allow" | "deny",
    answers?: Readonly<Record<string, string>>,
    scope: "once" | "always" = "once",
  ): Promise<void> {
    return this.approvals.respond(conversationId, approvalId, decision, answers, scope);
  }

  async close(): Promise<void> {
    this.stopping = true;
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

  async validate(
    thread: Thread,
    project: Project,
    agent: ResolvedAgentAccount,
    prompt: string,
    requested: PromptContext,
  ): Promise<LocatedSkill[]> {
    if (!prompt.trim())
      throw new ConversationError("Enter a prompt to start the conversation.", "prompt");

    const { mentions, attachmentIds } = requested;
    const projectRepositoryIds = new Set(project.repositories.map((repository) => repository.id));
    let previousEnd = 0;

    for (const { start, end, target } of mentions) {
      if (start < previousEnd || end <= start || end > prompt.length)
        throw new ConversationError(
          "Place each mention inside the prompt without overlapping another.",
          "context",
        );

      previousEnd = end;
      const repositoryId = mentionedRepositoryId(target);

      if (repositoryId !== null && !projectRepositoryIds.has(repositoryId))
        throw new ConversationError(
          "Mention Repositories, folders and files belonging to this Project.",
          "context",
        );

      if (
        (target.type === "file" || target.type === "folder") &&
        target.path
          .split("/")
          .some((segment) => ["", ".", ".."].includes(segment) || segment.includes("\0"))
      )
        throw new ConversationError(
          "Mention folders and files by their path inside a Repository.",
          "context",
        );
    }

    const threadIds = new Set(
      mentions.flatMap(({ target }) => (target.type === "thread" ? [target.threadId] : [])),
    );

    if (threadIds.size > 0) {
      const { threads } = await this.database.snapshot();

      for (const threadId of threadIds)
        if (
          threadId === thread.id ||
          !threads.some((item) => item.id === threadId && item.projectId === project.id)
        )
          throw new ConversationError(
            "Mention other Threads that still belong to this Project.",
            "context",
          );
    }

    if (new Set(attachmentIds).size !== attachmentIds.length)
      throw new ConversationError("Attach each file once.", "attachment");

    if (
      mentions.some(
        ({ target }) =>
          target.type === "attachment" && !attachmentIds.includes(target.attachmentId),
      )
    )
      throw new ConversationError("Mention only files attached to this message.", "attachment");

    const skillNames = [
      ...new Set(mentions.flatMap(({ target }) => (target.type === "skill" ? [target.name] : []))),
    ];

    const skillSources = {
      configDirectory: agent.account.configDirectory,
      repositoryPaths: project.repositories.map(
        (repository) =>
          thread.workspaces.find((workspace) => workspace.repositoryId === repository.id)
            ?.workspacePath ?? repository.repositoryPath,
      ),
    };

    const located: LocatedSkill[] = [];

    for (const name of skillNames) {
      const skill = await resolveSkill(skillSources, name);

      if (!skill)
        throw new ConversationError(`The skill "${name}" is no longer available.`, "context");

      located.push(skill);
    }

    return located;
  }

  async steer(
    conversationId: string,
    project: Project,
    prompt: string,
    requested: PromptContext,
    skills: readonly LocatedSkill[],
  ): Promise<boolean> {
    const run = this.runs.get(conversationId);
    const steering = run?.steering;
    const steer = steering?.session.steer;

    if (!run || run.ended || run.controller.signal.aborted || !steering || !steer) return false;

    const attachments = await this.attachments.stagedMetadata(requested.attachmentIds);

    const attached = await this.prompts.attachedContext(
      run.thread,
      project,
      prompt,
      { mentions: requested.mentions, attachments },
      skills,
    );

    return runPromise(
      steering.projector.interject((previous) =>
        steer({ prompt: `${prompt}${attached.section}`, images: attached.images }).pipe(
          Effect.as(true),
          Effect.catch(() => Effect.succeed(false)),
          Effect.tap((accepted) =>
            accepted
              ? attempt(() => this.recordSteer(run, previous, prompt, requested))
              : Effect.void,
          ),
        ),
      ),
    );
  }

  private async recordSteer(
    run: LiveRun,
    previous: Reply,
    prompt: string,
    requested: PromptContext,
  ): Promise<void> {
    if (previous.started)
      await this.emit(run, [await this.endResponse(run, previous.messageId, previous.text)]);

    await this.serialize(run, async () => {
      const events = await this.database
        .appendUserMessage(run.thread.id, run.id, prompt, requested)
        .catch((cause: unknown) => {
          throw cause instanceof AttachmentUnavailableError
            ? new ConversationError(cause.message, cause.field)
            : cause;
        });

      for (const event of events) this.callbacks.publish(event, run.conversationId);
    });
  }

  async reserve(
    thread: Thread,
    project: Project,
    agent: ResolvedAgentAccount,
    prompt: string,
    requested: PromptContext,
    create: boolean,
    baseBranches: ReadonlyMap<string, string>,
    conversationId = thread.id,
  ): Promise<void> {
    if (this.stopping) throw new ConversationError("The local service is shutting down.");
    if (this.runs.has(conversationId)) throw new ConversationError(activeRunMessage);

    const located = await this.validate(thread, project, agent, prompt, requested);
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
      status: "preparing",
      conversationId,
    };

    const events = await this.database
      .beginConversationRun(thread, run.id, prompt, create, requested, conversationId)
      .catch((cause: unknown) => {
        throw cause instanceof AttachmentUnavailableError
          ? new ConversationError(cause.message, cause.field)
          : cause;
      });

    this.runs.set(conversationId, run);
    const start = events.find((event) => event.type === "message-start");
    const context: MessageContext = {
      mentions: requested.mentions,
      attachments: (start?.type === "message-start" && start.context?.attachments) || [],
    };

    for (const event of events) this.callbacks.publish(event, conversationId);
    void this.execute(run, project, agent, prompt, context, located, baseBranches)
      .then(reservation.resolve, reservation.reject)
      .finally(() =>
        this.track(run, () => {
          run.ended = true;
          run.steering = undefined;

          if (this.runs.get(conversationId) === run) this.runs.delete(conversationId);
        })
          .catch((cause: unknown) => this.callbacks.reportError(cause))
          .finally(() => this.settled?.(conversationId, run.status)),
      );

    void run.finished.catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  private async endResponse(run: LiveRun, messageId: string, text: string) {
    const images = await this.attachments.keepEmbeddedImages(run.thread.id, text);

    return images.length
      ? { type: "message-end" as const, messageId, images }
      : { type: "message-end" as const, messageId };
  }

  private activityOf(root: LiveRun): ThreadActivity["status"] | null {
    if (root.ended || this.runs.get(root.conversationId) !== root) return null;
    if (
      root.status !== "preparing" &&
      root.status !== "running" &&
      root.status !== "awaiting-approval"
    )
      return null;

    return [root, ...root.children.values()].some(
      (run) => !run.ended && run.status === "awaiting-approval",
    )
      ? "awaiting-approval"
      : root.status;
  }

  private async track(run: LiveRun, update: () => void): Promise<void> {
    const root = run.parent ?? run;
    const before = this.activityOf(root);
    update();

    if (this.activityOf(root) !== before) await this.callbacks.snapshotChanged();
  }

  private exclusively<T>(threadId: string, work: () => Promise<T>): Promise<T> {
    const operation = (this.preparing.get(threadId) ?? Promise.resolve()).then(work);
    const settled = operation.then(
      () => undefined,
      () => undefined,
    );

    this.preparing.set(threadId, settled);
    void settled.then(() => {
      if (this.preparing.get(threadId) === settled) this.preparing.delete(threadId);
    });

    return operation;
  }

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

      for (const event of committed) this.callbacks.publish(event, run.conversationId);

      const status = committed.findLast((event) => event.type === "run-status");

      if (status?.type === "run-status")
        await this.track(run, () => {
          run.status = status.status;
        });
    });
  }

  private titleAndBranch(
    run: LiveRun,
    agent: ResolvedAgentAccount,
    cwd: string,
    prompt: string,
    rename: boolean,
  ): Promise<string | null> {
    return runPromise(
      attempt(async () => {
        const result = await this.generate({
          kind: "title",
          record: (progress) =>
            this.emit(run, [
              {
                type: "run-usage",
                phase: "metadata",
                sessionId: progress.sessionId,
                report: progress.type === "usage.reported" ? progress.report : null,
              },
            ]),
          agent,
          model: agent.titleModel ?? agent.defaultModel,
          effort: null,
          autoCompactWindow: agent.autoCompactWindow,
          cwd,
          signal: run.controller.signal,
          schema: titleSchema,
          systemPrompt:
            "You name software conversations. Reply with two independent names. title: a concise title of at most six words describing the user's request, in the user's language. branch: a short Git branch slug of two to four lowercase English words in kebab-case naming the code change itself, at most 30 characters, without prefix. The branch is not the title rewritten: pick the few words a developer would use for the change (for example, title \"Utiliser le modèle des titres pour les branches\" gives branch ai-branch-names).",
          toolDenial: { message: "Title generation cannot use tools." },
          prompt: `Name this conversation from the user's first message. Return only the structured result.\nCHEF_TITLE_REQUEST\n${JSON.stringify({ prompt: prompt.slice(0, 4000) })}`,
        });

        const { title, branch } = Schema.decodeUnknownSync(Title)(result.structuredOutput);
        const name = title.trim();

        if (rename && name && (await this.database.nameThread(run.thread.id, name))) {
          run.thread = { ...run.thread, name };
          await this.callbacks.snapshotChanged();
        }

        return branch;
      }).pipe(
        Effect.catch((cause) =>
          Effect.sync(() => {
            if (!run.controller.signal.aborted) this.callbacks.reportError(cause);

            return null;
          }),
        ),
      ),
    );
  }

  private async execute(
    run: LiveRun,
    project: Project,
    agent: ResolvedAgentAccount,
    prompt: string,
    request: MessageContext,
    skills: readonly LocatedSkill[],
    baseBranches: ReadonlyMap<string, string>,
  ): Promise<void> {
    const repositoryIds = [
      ...new Set(request.mentions.flatMap(({ target }) => mentionedRepositoryId(target) ?? [])),
    ];

    const messageId = randomUUID();
    let projector: EventProjector | undefined;
    let titling: Promise<string | null> = Promise.resolve(null);

    return runPromise(
      attempt(async () => {
        const directory = join(this.dataDirectory, "conversations", run.thread.id);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const cwd = await realpath(directory);

        const session = await this.database.conversationSession(run.conversationId);

        await this.exclusively(run.thread.id, async () => {
          const current = (await this.database.snapshot()).threads.find(
            (item) => item.id === run.thread.id,
          );

          if (current)
            run.thread = { ...run.thread, name: current.name, workspaces: current.workspaces };

          const planned =
            repositoryIds.length > 0
              ? repositoryIds
              : run.thread.workspaces.length === 0 && !session
                ? project.repositories.map((repository) => repository.id)
                : [];

          const prepared: ThreadWorkspace[] = [...run.thread.workspaces];
          const newRepositories = planned.filter(
            (id) => !prepared.some((workspace) => workspace.repositoryId === id),
          );

          const needsBranch = run.thread.mode === "worktree" && newRepositories.length > 0;
          const rename = run.thread.name === defaultThreadName;

          if (rename || needsBranch) titling = this.titleAndBranch(run, agent, cwd, prompt, rename);

          const branch = needsBranch ? threadBranch((await titling) || prompt) : null;

          const acquire = async (index: number): Promise<void> => {
            run.controller.signal.throwIfAborted();
            const selected = newRepositories[index];

            if (!selected) {
              run.thread = { ...run.thread, workspaces: prepared };

              await this.database.updateThread(run.thread);

              return;
            }

            const repository = project.repositories.find((item) => item.id === selected)!;

            if (run.thread.mode === "checkout") {
              prepared.push({
                repositoryId: repository.id,
                ...(await inspectThreadCheckout(repository.repositoryPath, run.controller.signal)),
              });

              await acquire(index + 1);
            } else {
              await withWorktree(
                repository,
                branch!,
                baseBranches.get(repository.id) ??
                  (await projectBaseBranch(repository, run.controller.signal)),
                join(this.dataDirectory, "worktrees", run.thread.id),
                async (workspace) => {
                  prepared.push(workspace);
                  await acquire(index + 1);
                },
                run.controller.signal,
              );
            }
          };

          await acquire(0);
        });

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

        const attached = await this.prompts.attachedContext(
          run.thread,
          project,
          prompt,
          request,
          skills,
        );

        const directories = [
          ...paths.filter((path) => path !== workingDirectory),
          ...attached.directories,
        ];

        const protectedDirectories =
          run.thread.mode === "worktree"
            ? project.repositories.map((repository) => repository.repositoryPath)
            : [];

        const approvalScope: ApprovalScope = {
          cwd: workingDirectory,
          workspaces: run.thread.workspaces.flatMap((workspace) => {
            const repository = project.repositories.find(
              (item) => item.id === workspace.repositoryId,
            );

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

        const context = `Project context supplied by Chef (authoritative registry; never invent repository paths):\n${JSON.stringify({ projectId: project.id, projectName: project.name, mode: run.thread.mode, workingDirectory: { path: workingDirectory, repositoryId: current?.repositoryId ?? null }, repositories: project.repositories.map((repository) => ({ id: repository.id, name: repository.name, checkoutPath: repository.repositoryPath, workspacePath: run.thread.workspaces.find((workspace) => workspace.repositoryId === repository.id)?.workspacePath ?? null })), activeRepositoryIds: repositoryIds.length > 0 ? repositoryIds : run.thread.workspaces.map((workspace) => workspace.repositoryId) })}\nYour current working directory is ${current ? "the workspace of the Repository with id workingDirectory.repositoryId" : "a Chef conversation directory, not a Repository"}; every other Repository is only at its listed workspacePath, so address it by that path. Only operate in the listed non-null workspace paths. In worktree mode never change a Repository's original checkout. Ask for normal tool approvals when required.`;

        const model = run.thread.model ?? agent.defaultModel;
        const effort =
          run.thread.effort ?? (run.thread.model === null ? agent.defaultEffort : null);

        const approve = this.approvals.permission(run, {
          scope: approvalScope,
          protectedDirectories,
        });

        const projection = makeEventProjector({
          messageId,
          phase: "response",
          replyLimit: Number.POSITIVE_INFINITY,
          emit: (events) => attempt(() => this.emit(run, events)),
          approve: (approval) => attempt(() => approve(approval)),
          ready: (token) =>
            attempt(() =>
              this.database.setConversationSession(
                run.conversationId,
                token.value,
                workingDirectory,
              ),
            ),
          checkpoint: (sessionId, checkpoint) =>
            attempt(() => this.database.setRunCheckpoint(run.id, sessionId, checkpoint)),
          coalescing: this.coalescing,
        });

        projector = projection;

        const delegable =
          EngineRegistry.find(agent.account.harnessId)?.capabilities.tools.mcpInjection ?? false;

        await this.emit(run, [{ type: "run-status", status: "running", message: null }]);
        await this.runTurn(
          {
            harnessId: agent.account.harnessId,
            executable: agent.executable,
            environment: agent.environment,
            model,
            effort,
            fastMode: run.thread.fastMode,
            planMode: run.thread.planMode,
            launchArguments: agent.launchArguments,
            autoCompactWindow: agent.autoCompactWindow,
            cwd: workingDirectory,
            directories,
            resume: session?.sessionId ?? null,
            resumeAt: session?.resumeAt ?? null,
            signal: run.controller.signal,
            protectedDirectories,
            delegate: delegable
              ? this.delegations.delegation(run, {
                  executable: agent.executable,
                  environment: agent.environment,
                  model,
                  effort,
                  fastMode: run.thread.fastMode,
                  launchArguments: agent.launchArguments,
                  autoCompactWindow: agent.autoCompactWindow,
                  cwd: workingDirectory,
                  approvalScope,
                  directories,
                  protectedDirectories,
                  context,
                })
              : undefined,
            prompt: `${context}\n${delegable ? "To hand a self-contained task to a supervised child run, use only Chef's delegate tool.\n" : ""}To show the user a local image, such as a screenshot you captured, embed it in your reply as Markdown with its absolute path, for example ![Settings page](/tmp/settings.png); Chef displays it inline.${attached.section}\n\nUser prompt:\n${prompt}`,
            images: attached.images,
          },
          (session) => {
            run.steering = { session, projector: projection };

            return projection.run(session);
          },
        );

        await Promise.allSettled([...run.children.values()].map((child) => child.finished));
        const reply = projection.reply();

        if (reply.started)
          await this.emit(run, [await this.endResponse(run, reply.messageId, reply.text)]);

        await titling;
        await this.emit(run, [{ type: "run-status", status: "completed", message: null }]);
      }).pipe(
        Effect.catch((cause) =>
          attempt(async () => {
            await Promise.allSettled([...run.children.values()].map((child) => child.finished));
            await titling;
            const reply = projector?.reply();

            await this.emit(run, [
              ...(reply?.started ? [await this.endResponse(run, reply.messageId, reply.text)] : []),
              {
                type: "run-status",
                status: run.controller.signal.aborted
                  ? this.stopping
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

function threadBranch(summary: string): string {
  const words =
    summary
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? [];

  let slug = "";

  for (const word of words.slice(0, 6)) {
    const next = slug ? `${slug}-${word}` : word;

    if (next.length > 30) break;
    slug = next;
  }

  return `chef/${slug || "thread"}-${randomBytes(2).toString("hex")}`;
}
