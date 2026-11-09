import { randomUUID } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import { AttachmentUnavailableError, type Database } from "@chef/database";
import {
  type ThreadEvent,
  type ThreadStatus,
  defaultMissionName,
  type MessageContext,
  mentionedRepositoryId,
  type Project,
  type Mission,
  type MissionActivity,
  type MissionWorkspace,
  type RunUsage,
} from "@chef/domain";
import type { PromptContext } from "@chef/protocol";
import { Effect, Schema } from "effect";

import type { ResolvedAgentAccount } from "../agent-accounts";
import type { AgentEffortControl, runEngineTurn } from "../agents";
import type { ApprovalScope } from "../approval-rules";
import type { EngineSession } from "../engines/Engine";
import { EngineRegistry } from "../engines/EngineRegistry";
import type { McpScope } from "../engines/pi/PiMcp";
import { attempt, runPromise } from "../errors";
import {
  freeMissionBranch,
  inspectMissionCheckout,
  projectBaseBranch,
  withWorktree,
} from "../missions";
import { resolveSkill, type LocatedSkill } from "../prompt-context";
import { skillLocation } from "../skills";
import { ThreadError } from "../threads";
import { ApprovalBroker, type ApprovalRun } from "./ApprovalBroker";
import type { AttachmentService } from "./AttachmentService";
import { autoEffortMonitor, watchTurn, type AutoEffortMonitor } from "./AutoEffortMonitor";
import { DelegationService } from "./DelegationService";
import { autoEffortBand, resolveAutoEffort, type TurnProgress } from "./EffortResolver";
import {
  makeEventProjector,
  type Coalescing,
  type EventBody,
  type EventProjector,
  type Reply,
} from "./EventProjector";
import type { Generate } from "./Generation";
import type { PromptAssembler } from "./PromptAssembler";

const conventionalCommitTypes = [
  "feat",
  "fix",
  "refactor",
  "perf",
  "docs",
  "test",
  "build",
  "ci",
  "style",
  "chore",
] as const;

type BranchType = (typeof conventionalCommitTypes)[number];

interface BranchName {
  type: BranchType;
  slug: string;
}

const Title = Schema.Struct({
  title: Schema.NonEmptyString.check(Schema.isMaxLength(100)),
  type: Schema.optional(Schema.String),
  branch: Schema.String.check(Schema.isMaxLength(100)),
});

const titleSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "branch"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: 100 },
    type: {
      type: "string",
      enum: conventionalCommitTypes,
      description: "Conventional Commits type of the code change.",
    },
    branch: {
      type: "string",
      maxLength: 100,
      description: "Short kebab-case English slug naming the code change, distinct from the title.",
    },
  },
};

const activeRunMessage =
  "This thread already has an active run. Wait for it to finish or stop it first.";

export interface LiveRun extends ApprovalRun<LiveRun> {
  finished: Promise<void>;
  events: Promise<void>;
  parent?: LiveRun;
  children: Map<string, LiveRun>;
  status: ThreadStatus;
  readonly threadId: string;
  steering?: { session: EngineSession; projector: EventProjector; autoEffort?: AutoEffortMonitor };
}

export interface ThreadCallbacks {
  publish(event: ThreadEvent, threadId: string): void;
  snapshotChanged(): Promise<void>;
  reportError(cause: unknown): void;
}

export interface RunServiceDependencies {
  readonly database: Database;
  readonly dataDirectory: string;
  readonly callbacks: ThreadCallbacks;
  readonly generate: Generate;
  readonly attachments: AttachmentService;
  readonly prompts: PromptAssembler;
  readonly runTurn: typeof runEngineTurn;
  readonly coalescing?: Coalescing;
  readonly settled?: (threadId: string, status: ThreadStatus) => void;
}

export class RunService {
  private readonly runs = new Map<string, LiveRun>();
  private readonly reserving = new Set<string>();
  // SAFETY: chats of one Mission share its workspaces, so they may run in parallel; only workspace preparation is serialized per Mission.
  private readonly preparing = new Map<string, Promise<void>>();
  private stopping = false;
  private readonly database: Database;
  private readonly dataDirectory: string;
  private readonly callbacks: ThreadCallbacks;
  private readonly generate: Generate;
  private readonly attachments: AttachmentService;
  private readonly prompts: PromptAssembler;
  private readonly runTurn: typeof runEngineTurn;
  private readonly coalescing?: Coalescing;
  private readonly settled?: (threadId: string, status: ThreadStatus) => void;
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
      run: (threadId) => this.runs.get(threadId),
      emit: (run, events) => this.emit(run, events),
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
      publish: (event, threadId) => this.callbacks.publish(event, threadId),
      reportError: (cause) => this.callbacks.reportError(cause),
    });
  }

  get closing(): boolean {
    return this.stopping;
  }

  busy(threadId: string): boolean {
    return this.reserving.has(threadId) || this.runs.has(threadId);
  }

  async claim<T>(threadId: string, work: () => Promise<T>): Promise<T> {
    if (this.busy(threadId)) throw new ThreadError(activeRunMessage);

    this.reserving.add(threadId);

    return runPromise(
      attempt(work).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            this.reserving.delete(threadId);
          }),
        ),
      ),
    );
  }

  activity(): MissionActivity[] {
    return [...this.runs.values()].flatMap((run) => {
      const status = this.activityOf(run);

      return status ? [{ missionId: run.mission.id, threadId: run.threadId, status }] : [];
    });
  }

  async cancel(threadId: string): Promise<void> {
    const run = this.runs.get(threadId);

    if (!run) throw new ThreadError("This thread has no active run to stop.");
    run.controller.abort(new ThreadError("Run stopped by you."));

    for (const approval of run.approvals.values())
      approval.resolve({ decision: "deny", message: "The run was stopped.", interrupt: true });

    await run.finished;
  }

  respond(
    threadId: string,
    approvalId: string,
    decision: "allow" | "deny",
    answers?: Readonly<Record<string, string>>,
    scope: "once" | "always" = "once",
  ): Promise<void> {
    return this.approvals.respond(threadId, approvalId, decision, answers, scope);
  }

  async close(): Promise<void> {
    this.stopping = true;
    await Promise.allSettled(
      [...this.runs.values()].map(async (run) => {
        run.controller.abort(new ThreadError("The local service is shutting down."));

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
    mission: Mission,
    project: Project,
    prompt: string,
    requested: PromptContext,
  ): Promise<LocatedSkill[]> {
    if (!prompt.trim()) throw new ThreadError("Enter a prompt to start the thread.", "prompt");

    const { mentions, attachmentIds } = requested;
    const projectRepositoryIds = new Set(project.repositories.map((repository) => repository.id));
    let previousEnd = 0;

    for (const { start, end, target } of mentions) {
      if (start < previousEnd || end <= start || end > prompt.length)
        throw new ThreadError(
          "Place each mention inside the prompt without overlapping another.",
          "context",
        );

      previousEnd = end;
      const repositoryId = mentionedRepositoryId(target);

      if (repositoryId !== null && !projectRepositoryIds.has(repositoryId))
        throw new ThreadError(
          "Mention Repositories, folders and files belonging to this Project.",
          "context",
        );

      if (
        (target.type === "file" || target.type === "folder") &&
        target.path
          .split("/")
          .some((segment) => ["", ".", ".."].includes(segment) || segment.includes("\0"))
      )
        throw new ThreadError(
          "Mention folders and files by their path inside a Repository.",
          "context",
        );
    }

    const missionIds = new Set(
      mentions.flatMap(({ target }) => (target.type === "mission" ? [target.missionId] : [])),
    );

    if (missionIds.size > 0) {
      const { missions } = await this.database.snapshot();

      for (const missionId of missionIds)
        if (
          missionId === mission.id ||
          !missions.some((item) => item.id === missionId && item.projectId === project.id)
        )
          throw new ThreadError(
            "Mention other Missions that still belong to this Project.",
            "context",
          );
    }

    if (new Set(attachmentIds).size !== attachmentIds.length)
      throw new ThreadError("Attach each file once.", "attachment");

    if (
      mentions.some(
        ({ target }) =>
          target.type === "attachment" && !attachmentIds.includes(target.attachmentId),
      )
    )
      throw new ThreadError("Mention only files attached to this message.", "attachment");

    const skillNames = [
      ...new Set(mentions.flatMap(({ target }) => (target.type === "skill" ? [target.name] : []))),
    ];

    const skillsDirectory = skillLocation(this.dataDirectory).directory;
    const located: LocatedSkill[] = [];

    for (const name of skillNames) {
      const skill = await resolveSkill(skillsDirectory, name);

      if (!skill) throw new ThreadError(`The skill "${name}" is no longer available.`, "context");

      located.push(skill);
    }

    return located;
  }

  async steer(
    threadId: string,
    project: Project,
    prompt: string,
    requested: PromptContext,
    skills: readonly LocatedSkill[],
  ): Promise<boolean> {
    const run = this.runs.get(threadId);
    const steering = run?.steering;
    const steer = steering?.session.steer;

    if (!run || run.ended || run.controller.signal.aborted || !steering || !steer) return false;

    const attachments = await this.attachments.stagedMetadata(requested.attachmentIds);

    const attached = await this.prompts.attachedContext(
      run.mission,
      project,
      prompt,
      { mentions: requested.mentions, attachments },
      skills,
    );

    return runPromise(
      steering.projector.interject((previous) =>
        steer({
          prompt: `${prompt}${attached.section}`,
          userPrompt: prompt,
          images: attached.images,
        }).pipe(
          Effect.as(true),
          Effect.catch(() => Effect.succeed(false)),
          Effect.tap((accepted) =>
            accepted
              ? attempt(() => this.recordSteer(run, previous, prompt, requested)).pipe(
                  Effect.tap(() => Effect.sync(() => steering.autoEffort?.steered(prompt))),
                )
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
        .appendUserMessage(run.mission.id, run.id, prompt, requested)
        .catch((cause: unknown) => {
          throw cause instanceof AttachmentUnavailableError
            ? new ThreadError(cause.message, cause.field)
            : cause;
        });

      for (const event of events) this.callbacks.publish(event, run.threadId);
    });
  }

  async reserve(
    mission: Mission,
    project: Project,
    agent: ResolvedAgentAccount,
    prompt: string,
    requested: PromptContext,
    create: boolean,
    baseBranches: ReadonlyMap<string, string>,
    threadId = mission.id,
  ): Promise<void> {
    if (this.stopping) throw new ThreadError("The local service is shutting down.");
    if (this.runs.has(threadId)) throw new ThreadError(activeRunMessage);

    const located = await this.validate(mission, project, prompt, requested);
    const reservation = Promise.withResolvers<void>();
    const run: LiveRun = {
      id: randomUUID(),
      mission,
      controller: new AbortController(),
      approvals: new Map(),
      finished: reservation.promise,
      events: Promise.resolve(),
      children: new Map(),
      ended: false,
      status: "preparing",
      threadId,
    };

    const events = await this.database
      .beginThreadRun(mission, run.id, prompt, create, requested, threadId)
      .catch((cause: unknown) => {
        throw cause instanceof AttachmentUnavailableError
          ? new ThreadError(cause.message, cause.field)
          : cause;
      });

    this.runs.set(threadId, run);
    const start = events.find((event) => event.type === "message-start");
    const context: MessageContext = {
      mentions: requested.mentions,
      attachments: (start?.type === "message-start" && start.context?.attachments) || [],
    };

    for (const event of events) this.callbacks.publish(event, threadId);
    void this.execute(run, project, agent, prompt, context, located, baseBranches)
      .then(reservation.resolve, reservation.reject)
      .finally(() =>
        this.track(run, () => {
          run.ended = true;
          run.steering = undefined;

          if (this.runs.get(threadId) === run) this.runs.delete(threadId);
        })
          .catch((cause: unknown) => this.callbacks.reportError(cause))
          .finally(() => this.settled?.(threadId, run.status)),
      );

    void run.finished.catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  private async endResponse(run: LiveRun, messageId: string, text: string) {
    const images = await this.attachments.keepEmbeddedImages(run.mission.id, text);

    return images.length
      ? { type: "message-end" as const, messageId, images }
      : { type: "message-end" as const, messageId };
  }

  private activityOf(root: LiveRun): MissionActivity["status"] | null {
    if (root.ended || this.runs.get(root.threadId) !== root) return null;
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

  private exclusively<T>(missionId: string, work: () => Promise<T>): Promise<T> {
    const operation = (this.preparing.get(missionId) ?? Promise.resolve()).then(work);
    const settled = operation.then(
      () => undefined,
      () => undefined,
    );

    this.preparing.set(missionId, settled);
    void settled.then(() => {
      if (this.preparing.get(missionId) === settled) this.preparing.delete(missionId);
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
      const committed: ThreadEvent[] = [];

      for (const event of events)
        committed.push(
          await this.database.appendThreadEvent({
            ...event,
            missionId: run.mission.id,
            runId: run.id,
          }),
        );

      for (const event of committed) this.callbacks.publish(event, run.threadId);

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
  ): Promise<BranchName | null> {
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
          cwd,
          signal: run.controller.signal,
          schema: titleSchema,
          systemPrompt:
            "You name software threads. Reply with a title, a change type and a branch name. title: a concise title of at most six words describing the user's request, in the user's language. type: the Conventional Commits type of the change (feat for new behavior, fix for a bug, refactor for restructuring without behavior change, perf, docs, test, build, ci, style, or chore for maintenance). branch: a short Git branch slug of two to four lowercase English words in kebab-case naming the code change itself, at most 30 characters, without prefix. The branch is not the title rewritten: pick the few words a developer would use for the change (for example, title \"Utiliser le modèle des titres pour les branches\" gives branch ai-branch-names).",
          toolDenial: { message: "Title generation cannot use tools." },
          prompt: `Name this thread from the user's first message. Return only the structured result.\nCHEF_TITLE_REQUEST\n${JSON.stringify({ prompt: prompt.slice(0, 4000) })}`,
        });

        const { title, type, branch } = Schema.decodeUnknownSync(Title)(result.structuredOutput);
        const name = title.trim();

        if (rename && name && (await this.database.nameMission(run.mission.id, name))) {
          run.mission = { ...run.mission, name };
          await this.callbacks.snapshotChanged();
        }

        return { type: branchType(type), slug: branch };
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
    let titling: Promise<BranchName | null> = Promise.resolve(null);

    return runPromise(
      attempt(async () => {
        const directory = join(this.dataDirectory, "conversations", run.mission.id);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const cwd = await realpath(directory);

        const session = await this.database.threadSession(run.threadId);

        await this.exclusively(run.mission.id, async () => {
          const current = (await this.database.snapshot()).missions.find(
            (item) => item.id === run.mission.id,
          );

          if (current)
            run.mission = { ...run.mission, name: current.name, workspaces: current.workspaces };

          const planned =
            repositoryIds.length > 0
              ? repositoryIds
              : run.mission.workspaces.length === 0 && !session
                ? project.repositories.map((repository) => repository.id)
                : [];

          const prepared: MissionWorkspace[] = [...run.mission.workspaces];
          const newRepositories = planned.filter(
            (id) => !prepared.some((workspace) => workspace.repositoryId === id),
          );

          const needsBranch = run.mission.mode === "worktree" && newRepositories.length > 0;
          const rename = run.mission.name === defaultMissionName;

          if (rename || needsBranch) titling = this.titleAndBranch(run, agent, cwd, prompt, rename);

          const branch = needsBranch
            ? await freeMissionBranch(
                newRepositories.map(
                  (id) => project.repositories.find((item) => item.id === id)!.repositoryPath,
                ),
                missionBranch(await titling, prompt),
                run.controller.signal,
              )
            : null;

          const acquire = async (index: number): Promise<void> => {
            run.controller.signal.throwIfAborted();
            const selected = newRepositories[index];

            if (!selected) {
              run.mission = { ...run.mission, workspaces: prepared };

              await this.database.updateMission(run.mission);

              return;
            }

            const repository = project.repositories.find((item) => item.id === selected)!;

            if (run.mission.mode === "checkout") {
              prepared.push({
                repositoryId: repository.id,
                ...(await inspectMissionCheckout(repository.repositoryPath, run.controller.signal)),
              });

              await acquire(index + 1);
            } else {
              await withWorktree(
                repository,
                branch!,
                baseBranches.get(repository.id) ??
                  (await projectBaseBranch(repository, run.controller.signal)),
                join(this.dataDirectory, "worktrees", run.mission.id),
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

        for (const workspace of run.mission.workspaces) {
          const inspected = await inspectMissionCheckout(
            workspace.workspacePath,
            run.controller.signal,
          );

          if (inspected.workspacePath !== workspace.workspacePath)
            throw new ThreadError(
              "A Mission workspace moved or was redirected. Restore its original path before continuing.",
            );

          paths.push(workspace.workspacePath);
        }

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

        const attached = await this.prompts.attachedContext(
          run.mission,
          project,
          prompt,
          request,
          skills,
        );

        const protectedDirectories =
          run.mission.mode === "worktree"
            ? project.repositories.map((repository) => repository.repositoryPath)
            : [];

        const approvalScope: ApprovalScope = {
          cwd: workingDirectory,
          workspaces: run.mission.workspaces.flatMap((workspace) => {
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

        const context = `Project context supplied by Chef (authoritative registry; never invent repository paths):\n${JSON.stringify({ projectId: project.id, projectName: project.name, mode: run.mission.mode, workingDirectory: { path: workingDirectory, repositoryId: current?.repositoryId ?? null }, repositories: project.repositories.map((repository) => ({ id: repository.id, name: repository.name, checkoutPath: repository.repositoryPath, workspacePath: run.mission.workspaces.find((workspace) => workspace.repositoryId === repository.id)?.workspacePath ?? null })), activeRepositoryIds: repositoryIds.length > 0 ? repositoryIds : run.mission.workspaces.map((workspace) => workspace.repositoryId) })}\nYour current working directory is ${current ? "the workspace of the Repository with id workingDirectory.repositoryId" : "a Chef thread directory, not a Repository"}; every other Repository is only at its listed workspacePath, so address it by that path. Only operate in the listed non-null workspace paths. In worktree mode never change a Repository's original checkout. Ask for normal tool approvals when required.`;

        const model = run.mission.model ?? agent.defaultModel;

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

        const judgeEffort = (signal: AbortSignal, progress?: TurnProgress) =>
          resolveAutoEffort({
            pi: agent.pi,
            model,
            prompt,
            ceiling: agent.autoEffortCeiling,
            signal,
            progress,
          });

        const classifierUsage = (report: RunUsage): EventBody => ({
          type: "run-usage",
          phase: "metadata",
          sessionId: null,
          report,
        });

        // SAFETY: Auto picks the first level of each message against this prompt; the turn's monitor may change it mid-turn. When the classifier model cannot decide, fall back to the provider's default effort, and only then to the engine default (null). The classifier's usage is recorded as run metadata so the applied level stays auditable, mirroring title generation.
        if (planned.auto) {
          const resolved = await judgeEffort(run.controller.signal);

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

          if (recorded.length > 0) await this.emit(run, recorded);
        }

        const autoBand = planned.auto
          ? await autoEffortBand({ pi: agent.pi, model, ceiling: agent.autoEffortCeiling })
          : [];

        let monitor: AutoEffortMonitor | undefined;

        const effortControl: AgentEffortControl | undefined =
          autoBand.length > 1
            ? {
                levels: autoBand,
                startsAt: effort,
                set: (level, reason) =>
                  monitor
                    ? monitor.requested(level, reason)
                    : Promise.resolve({ text: "This turn hasn't started yet.", isError: true }),
              }
            : undefined;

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
              this.database.setThreadSession(run.threadId, token.value, workingDirectory),
            ),
          coalescing: this.coalescing,
        });

        projector = projection;

        const delegable =
          EngineRegistry.find(agent.account.harnessId)?.capabilities.tools.delegation ?? false;

        // SAFETY: a Thread has no bot yet, so its runs reach every enabled MCP server; a bot's runs will pass { type: "bot", servers: bot.mcpServers }, and children inherit whichever scope their parent had.
        const mcp: McpScope = { type: "enabled" };

        await this.emit(run, [{ type: "run-status", status: "running", message: null }]);
        await this.runTurn(
          {
            harnessId: agent.account.harnessId,
            pi: agent.pi,
            environment: agent.environment,
            model,
            effort,
            cwd: workingDirectory,
            resume: session?.sessionId ?? null,
            signal: run.controller.signal,
            protectedDirectories,
            mcp,
            effortControl,
            delegate: delegable
              ? this.delegations.delegation(run, {
                  pi: agent.pi,
                  environment: agent.environment,
                  model,
                  effort,
                  cwd: workingDirectory,
                  approvalScope,
                  protectedDirectories,
                  mcp,
                  context,
                  auto: planned.auto
                    ? {
                        levels: autoBand,
                        ceiling: agent.autoEffortCeiling,
                        current: () => monitor?.current() ?? effort,
                      }
                    : undefined,
                })
              : undefined,
            prompt: `${context}\n${delegable ? "To hand a self-contained mission to a supervised child run, use only Chef's delegate tool.\n" : ""}To show the user a local image, such as a screenshot you captured, embed it in your reply as Markdown with its absolute path, for example ![Settings page](/tmp/settings.png); Chef displays it inline.${attached.section}\n\nUser prompt:\n${prompt}`,
            userPrompt: prompt,
            images: attached.images,
          },
          (session) => {
            if (!planned.auto) {
              run.steering = { session, projector: projection };

              return projection.run(session);
            }

            const turnMonitor = autoEffortMonitor({
              control: session.turnEffort,
              initial: effort,
              resolve: (progress, signal) => judgeEffort(signal, progress),
              usage: (report) => this.emit(run, [classifierUsage(report)]),
              changed: (change) => this.emit(run, [{ type: "effort-changed", ...change }]),
              signal: run.controller.signal,
            });

            monitor = turnMonitor;
            run.steering = { session, projector: projection, autoEffort: turnMonitor };

            return watchTurn(turnMonitor, session, projection.run);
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

function branchType(type: string | undefined): BranchType {
  return conventionalCommitTypes.find((item) => item === type?.trim().toLowerCase()) ?? "chore";
}

function missionBranch(name: BranchName | null, prompt: string): string {
  const type = name?.type ?? "chore";
  const words =
    (name?.slug.trim() || prompt)
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .match(/[a-z0-9]+/g)
      ?.filter((word, index) => index > 0 || word !== type) ?? [];

  let slug = "";

  for (const word of words.slice(0, 6)) {
    const next = slug ? `${slug}-${word}` : word;

    if (next.length > 30) break;
    slug = next;
  }

  return `${type}/${slug || "mission"}`;
}
