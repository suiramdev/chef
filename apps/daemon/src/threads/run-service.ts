import { randomUUID } from "node:crypto";

import { AttachmentUnavailableError, ThreadRewindError, type Database } from "@chef/database";
import type {
  ThreadEvent,
  ThreadStatus,
  MessageContext,
  Project,
  Mission,
  MissionActivity,
} from "@chef/domain";
import { defaultAgentName, messageContext } from "@chef/domain";
import type { PromptContext } from "@chef/protocol";
import { Effect } from "effect";

import type { ResolvedAgentAccount } from "../agents/accounts";
import { botManager } from "../agents/agent-manager";
import { Bots } from "../agents/bots";
import { LiveSessions } from "../agents/live-sessions";
import { type AgentManager, type AgentMissions, refuse } from "../agents/request";
import type { runEngineTurn } from "../agents/run";
import type { Generate } from "../generation/generation";
import type { BranchChoice } from "../missions/branches";
import { attempt, runPromise } from "../shared/errors";
import type { LocatedSkill } from "../skills/locate";
import { AgentService } from "./agent-service";
import { ApprovalBroker } from "./approvals/approval-broker";
import type { AttachmentService } from "./attachment-service";
import { ThreadError } from "./errors";
import type { Coalescing, EventBody, Reply } from "./event-projector";
import type { LiveRun, RunHost, ThreadCallbacks } from "./live-run";
import type { PromptAssembler } from "./prompt-assembler";
import { validatePrompt } from "./prompt-validation";
import { executeRun } from "./run-execution";

const activeRunMessage =
  "This thread already has an active run. Wait for it to finish or stop it first.";

export interface RunServiceDependencies {
  readonly database: Database;
  readonly dataDirectory: string;
  readonly callbacks: ThreadCallbacks;
  readonly generate: Generate;
  readonly attachments: AttachmentService;
  readonly prompts: PromptAssembler;
  readonly runTurn: typeof runEngineTurn;
  readonly sessions?: LiveSessions;
  readonly coalescing?: Coalescing;
  readonly settled?: (threadId: string, status: ThreadStatus) => void;
  readonly startMission: (
    parent: Mission,
    prompt: string,
    projectId: string | null | undefined,
  ) => Promise<Mission>;
}

export class RunService {
  private readonly runs = new Map<string, LiveRun>();
  private readonly reserving = new Set<string>();
  // SAFETY: chats of one Mission share its workspaces, so they may run in parallel; only workspace preparation is serialized per Mission.
  private readonly preparing = new Map<string, Promise<void>>();
  // SAFETY: the workspace lease: one run per Mission may change its workspace (commands and file edits) at a time, from its first such action until the run ends, approvals included. Held in memory: no run outlives the daemon.
  private readonly leases = new Map<string, LiveRun>();
  private stopping = false;
  private readonly database: Database;
  private readonly dataDirectory: string;
  private readonly callbacks: ThreadCallbacks;
  private readonly generate: Generate;
  private readonly attachments: AttachmentService;
  private readonly prompts: PromptAssembler;
  private readonly runTurn: typeof runEngineTurn;
  private readonly sessions: LiveSessions;
  private readonly coalescing?: Coalescing;
  private readonly settled?: (threadId: string, status: ThreadStatus) => void;
  private readonly startMission: RunServiceDependencies["startMission"];
  private readonly approvals: ApprovalBroker<LiveRun>;
  private readonly agents: AgentService;
  private readonly agentManager: AgentManager;
  private readonly execution: RunHost;

  constructor(dependencies: RunServiceDependencies) {
    this.database = dependencies.database;
    this.dataDirectory = dependencies.dataDirectory;
    this.callbacks = dependencies.callbacks;
    this.generate = dependencies.generate;
    this.attachments = dependencies.attachments;
    this.prompts = dependencies.prompts;
    this.runTurn = dependencies.runTurn;
    this.sessions = dependencies.sessions ?? new LiveSessions();
    this.coalescing = dependencies.coalescing;
    this.settled = dependencies.settled;
    this.startMission = dependencies.startMission;

    this.approvals = new ApprovalBroker({
      database: this.database,
      run: (threadId) => this.runs.get(threadId),
      emit: (run, events) => this.emit(run, events),
      lease: (run) => this.lease(run),
    });

    this.agentManager = botManager(new Bots(this.database), () => this.callbacks.snapshotChanged());

    this.agents = new AgentService({
      agentManager: this.agentManager,
      missions: (run) => this.missionsFor(run),
      database: this.database,
      sessions: this.sessions,
      coalescing: this.coalescing,
      runTurn: this.runTurn,
      closing: () => this.stopping,
      permission: (run, policy) => this.approvals.permission(run, policy),
      emit: (run, events) => this.emit(run, events),
      serialize: (run, work) => this.serialize(run, work),
      track: (run, update) => this.track(run, update),
      publish: (event, threadId) => this.callbacks.publish(event, threadId),
      reportError: (cause) => this.callbacks.reportError(cause),
      endResponse: (run, messageId, text) => this.endResponse(run, messageId, text),
    });

    this.execution = {
      database: this.database,
      dataDirectory: this.dataDirectory,
      callbacks: this.callbacks,
      generate: this.generate,
      prompts: this.prompts,
      runTurn: this.runTurn,
      sessions: this.sessions,
      coalescing: this.coalescing,
      approvals: this.approvals,
      agents: this.agents,
      agentManager: this.agentManager,
      missions: (run) => this.missionsFor(run),
      closing: () => this.stopping,
      emit: (run, events) => this.emit(run, events),
      endResponse: (run, messageId, text) => this.endResponse(run, messageId, text),
      exclusively: (missionId, work) => this.exclusively(missionId, work),
    };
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

  async rewind(threadId: string, messageId: string): Promise<void> {
    if (this.stopping) throw new ThreadError("The local service is shutting down.");

    const rewound = await this.claim(threadId, async () => {
      const events = await this.database
        .rewindThread(threadId, messageId)
        .catch((cause: unknown) => {
          throw cause instanceof ThreadRewindError ? new ThreadError(cause.message) : cause;
        });

      // SAFETY: the kept session still holds the dropped turns; the next run reopens the session at the rewind point.
      await this.sessions.discard(threadId);

      return events;
    });

    this.callbacks.publish(rewound, threadId);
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

    await this.sessions.close();
  }

  validate(
    mission: Mission,
    project: Project | null,
    prompt: string,
    requested: PromptContext,
  ): Promise<LocatedSkill[]> {
    return validatePrompt(this.database, this.dataDirectory, mission, project, prompt, requested);
  }

  async steer(
    threadId: string,
    project: Project | null,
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
    project: Project | null,
    agent: ResolvedAgentAccount,
    prompt: string,
    requested: PromptContext,
    create: boolean,
    branches: ReadonlyMap<string, BranchChoice>,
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
    const context: MessageContext = messageContext(
      requested,
      (start?.type === "message-start" && start.context?.attachments) || [],
    );

    for (const event of events) this.callbacks.publish(event, threadId);
    void executeRun(this.execution, run, project, agent, prompt, context, located, branches)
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

  // SAFETY: the new Mission takes the settings its parent's run uses now, which a later message may change, and the thread records it so the user can follow it.
  private missionsFor(run: LiveRun): AgentMissions {
    return {
      start: async (prompt, projectId) => {
        if (this.stopping) return refuse("The local service is shutting down.");
        const parent = (run.parent ?? run).mission;
        const started = await this.startMission(parent, prompt, projectId).catch(
          (cause: unknown) => {
            if (cause instanceof ThreadError) return cause;

            throw cause;
          },
        );

        if (started instanceof ThreadError) return refuse(started.message);
        await this.emit(run, [{ type: "mission-started", startedMissionId: started.id }]);

        return { text: JSON.stringify({ id: started.id, name: started.name }), isError: false };
      },
    };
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

    if (run.ended && this.leases.get(run.mission.id) === run) this.leases.delete(run.mission.id);

    if (this.activityOf(root) !== before) await this.callbacks.snapshotChanged();
  }

  private lease(run: LiveRun): string | null {
    if (run.readOnly || run.parent?.readOnly)
      return "This run is read-only: Chef refuses its commands and file edits. Read files with the read tools, and report what should change instead.";

    const missionId = run.mission.id;
    const holder = this.leases.get(missionId);

    if (holder === run) return null;
    if (holder === undefined && !run.ended) {
      this.leases.set(missionId, run);

      return null;
    }

    const who = holder
      ? `${holder.agentName ?? defaultAgentName} ${holder.threadId === run.threadId ? "in this thread" : "in another thread of this Mission"}`
      : "Another run";

    return `${who} is changing this Mission's workspace right now, and only one run may change it at a time. Wait until it finishes, or ask the user to stop it, then try again. You can still read files meanwhile.`;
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
}
