import { randomUUID } from "node:crypto";

import {
  type AgentChangesInput,
  AttachmentUnavailableError,
  ThreadRewindError,
  type Database,
  type ThreadRunContext,
} from "@chef/database";
import type {
  ApprovalMode,
  Author,
  Bot,
  ThreadEvent,
  MessageContext,
  Project,
  Mission,
  AgentChatActivity,
  MissionActivity,
  WaitingApproval,
} from "@chef/domain";
import {
  agentMessageStopReason,
  defaultAgentName,
  messageContext,
  strictestApprovalMode,
  threadApprovalMode,
} from "@chef/domain";
import { Effect } from "effect";

import type { ResolvedAgentAccount } from "../agents/accounts";
import { botManager } from "../agents/agent-manager";
import { Bots } from "../agents/bots";
import type { CredentialAnswer, CredentialVault } from "../agents/credentials";
import { agentRuleProposals, agentRules } from "../agents/learning";
import { LiveSessions } from "../agents/live-sessions";
import {
  type AgentHandOffRequest,
  type AgentManager,
  type AgentMessages,
  type AgentMissionRequest,
  type AgentTakeOverRequest,
  type AgentMissions,
  refuse,
} from "../agents/request";
import type { runEngineTurn } from "../agents/run";
import type { Generate } from "../generation/generation";
import type { BranchChoice } from "../missions/branches";
import { PluginError } from "../plugins/errors";
import { attempt, runPromise } from "../shared/errors";
import type { LocatedSkill } from "../skills/locate";
import { type AgentChat, type ChatSurroundings, executeChatRun } from "./agent-chat-run";
import {
  type AgentMessageDelivery,
  type AgentMessageResult,
  chefHeading,
  promptHeading,
  userHeading,
} from "./agent-messages";
import { AgentService, botReference } from "./agent-service";
import { type ApprovalAsk, ApprovalBroker } from "./approvals/approval-broker";
import type { AttachmentService } from "./attachment-service";
import { ThreadError } from "./errors";
import type { Coalescing, EventBody, Reply } from "./event-projector";
import type { LiveRun, MissionRun, RunHost, ThreadCallbacks } from "./live-run";
import type { PromptAssembler } from "./prompt-assembler";
import { validatePrompt } from "./prompt-validation";
import { executeRun } from "./run-execution";

const activeRunMessage =
  "This conversation already has an active run. Wait for it to finish or stop it first.";

export type MissionStarter =
  | { readonly type: "mission"; readonly mission: Mission }
  | { readonly type: "agent-chat"; readonly botId: string };

export type OwnerChanged = { readonly text: string; readonly here: boolean };

export type OwnerCaller = { readonly botId: string | null; readonly missionId: string | null };

export type OwnerRequest =
  | ({ readonly type: "hand-off" } & AgentHandOffRequest)
  | ({ readonly type: "take-over" } & AgentTakeOverRequest);

export type SettledRun = Pick<LiveRun, "threadId" | "status" | "id" | "continues">;

export interface RunServiceDependencies {
  readonly database: Database;
  readonly dataDirectory: string;
  readonly callbacks: ThreadCallbacks;
  readonly generate: Generate;
  readonly attachments: AttachmentService;
  readonly prompts: PromptAssembler;
  readonly runTurn: typeof runEngineTurn;
  readonly sessions?: LiveSessions;
  readonly credentials?: CredentialVault;
  readonly coalescing?: Coalescing;
  readonly settled?: (run: SettledRun) => void;
  readonly waiting?: {
    readonly after: number;
    report(run: LiveRun, approvalId: string, ask: ApprovalAsk): void;
  };
  readonly startMission: (from: MissionStarter, request: AgentMissionRequest) => Promise<Mission>;
  readonly changeOwner: (caller: OwnerCaller, request: OwnerRequest) => Promise<OwnerChanged>;
  readonly deliverable?: (threadId: string) => void;
  readonly agentMessages?: AgentMessageDelivery;
}

const agentRun = (run: LiveRun): LiveRun => (run.delegator ? agentRun(run.delegator) : run);

export class RunService {
  private readonly runs = new Map<string, LiveRun>();
  private readonly reserving = new Set<string>();
  // SAFETY: chats of one Mission share its workspaces, so they may run in parallel; only workspace preparation is serialized per Mission.
  private readonly preparing = new Map<string, Promise<void>>();
  // SAFETY: the workspace lease: one run per Mission may change its workspace (commands and file edits) at a time, from its first such action until the run ends, approvals included. Held in memory: no run outlives the daemon.
  private readonly leases = new Map<string, LiveRun>();
  private stopping = false;
  private readonly settling = new Set<Promise<void>>();
  private readonly database: Database;
  private readonly dataDirectory: string;
  private readonly callbacks: ThreadCallbacks;
  private readonly generate: Generate;
  private readonly attachments: AttachmentService;
  private readonly prompts: PromptAssembler;
  private readonly runTurn: typeof runEngineTurn;
  private readonly sessions: LiveSessions;
  private readonly credentials?: CredentialVault;
  private readonly coalescing?: Coalescing;
  private readonly settled?: (run: SettledRun) => void;
  private readonly startMission: RunServiceDependencies["startMission"];
  private readonly changeOwner: RunServiceDependencies["changeOwner"];
  private readonly deliverable?: (threadId: string) => void;
  private readonly agentMessages?: AgentMessageDelivery;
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
    this.credentials = dependencies.credentials;
    this.coalescing = dependencies.coalescing;
    this.settled = dependencies.settled;
    this.startMission = dependencies.startMission;
    this.changeOwner = dependencies.changeOwner;
    this.deliverable = dependencies.deliverable;
    this.agentMessages = dependencies.agentMessages;

    this.approvals = new ApprovalBroker({
      database: this.database,
      run: (threadId) => this.runs.get(threadId),
      emit: (run, events) => this.emit(run, events),
      lease: (run) => this.lease(run),
      mode: (run) => this.currentApprovalMode(run),
      saveCredentials: async (run, request, answer) => {
        if (!this.credentials) throw new ThreadError("This service can't save credentials.");

        await this.credentials.save(agentRun(run).agent?.botId ?? null, request, answer);
        await this.callbacks.snapshotChanged();
      },
      waitingAfter: dependencies.waiting?.after,
      waiting: (run, approvalId, ask) => {
        if (run.mission) dependencies.waiting?.report(run, approvalId, ask);
      },
    });

    this.agentManager = botManager(new Bots(this.database), () => this.callbacks.snapshotChanged());

    this.agents = new AgentService({
      agentManager: this.agentManager,
      missions: (run) => this.missionsFor(run),
      database: this.database,
      sessions: this.sessions,
      coalescing: this.coalescing,
      credentials: this.credentials,
      runTurn: this.runTurn,
      closing: () => this.stopping,
      permission: (run, policy) => this.approvals.permission(run, policy),
      emit: (run, events) => this.emit(run, events),
      serialize: (run, work) => this.serialize(run, work),
      track: async (run, update) => {
        await this.track(run, update);
      },
      publish: (event, threadId) => this.callbacks.publish(event, threadId),
      reportError: (cause) => this.callbacks.reportError(cause),
      endResponse: (run, messageId, text) => this.endResponse(run, messageId, text),
      collaborated: (root, bot, answer) =>
        this.agentMessages?.collaborated(root, bot, answer) ?? Promise.resolve(),
    });

    this.execution = {
      database: this.database,
      dataDirectory: this.dataDirectory,
      callbacks: this.callbacks,
      generate: this.generate,
      prompts: this.prompts,
      runTurn: this.runTurn,
      sessions: this.sessions,
      credentials: this.credentials,
      coalescing: this.coalescing,
      approvals: this.approvals,
      agents: this.agents,
      agentManager: this.agentManager,
      missions: (run) => this.missionsFor(run),
      messages: (run) => this.messagesFor(run),
      rules: (run, botId) =>
        agentRules({
          bot: () => this.database.bot(botId),
          undone: () => this.database.undoneAgentChanges(botId),
          record: (input) => this.learn(run, input),
        }),
      ruleProposals: (run, botId) =>
        agentRuleProposals({
          bot: () => this.database.bot(botId),
          declined: () => this.database.declinedRules(botId),
          waiting: () => this.database.waitingRules(botId),
          hold: (rule) => {
            if (run.proposedRule !== undefined) return false;
            run.proposedRule = rule;

            return true;
          },
        }),
      recordRuleProposal: (run) => this.recordRuleProposal(run),
      learn: (run, input) => this.learn(run, input),
      closing: () => this.stopping,
      emit: (run, events) => this.emit(run, events),
      compacted: (run) => this.emit(run, [{ type: "context-usage", usage: null }]),
      endResponse: (run, messageId, text) => this.endResponse(run, messageId, text),
      exclusively: (missionId, work) => this.exclusively(missionId, work),
      steerable: (run) => this.deliverable?.(run.threadId),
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
            this.deliverable?.(threadId);
          }),
        ),
      ),
    );
  }

  activity(): MissionActivity[] {
    return [...this.runs.values()].flatMap((run) => {
      const status = this.activityOf(run);

      return status && run.mission
        ? [{ missionId: run.mission.id, threadId: run.threadId, status, startedAt: run.startedAt }]
        : [];
    });
  }

  compactingThreadIds(): string[] {
    return this.sessions.compactingThreadIds();
  }

  chatActivity(): AgentChatActivity[] {
    return [...this.runs.values()].flatMap((run) => {
      const status = this.activityOf(run);
      const botId = run.agent?.botId;

      return status && !run.mission && botId
        ? [{ botId, threadId: run.threadId, status, startedAt: run.startedAt }]
        : [];
    });
  }

  waitingApprovals(): WaitingApproval[] {
    return [...this.runs.values()].flatMap((root) => {
      const mission = root.mission;

      if (!mission || root.ended) return [];

      return [root, ...root.children.values()].flatMap((run) =>
        run.ended
          ? []
          : [...run.approvals].flatMap(([approvalId, { ask, requestedAt }]) =>
              ask && requestedAt
                ? [
                    {
                      ...ask,
                      missionId: mission.id,
                      threadId: root.threadId,
                      approvalId,
                      requestedAt,
                    },
                  ]
                : [],
            ),
      );
    });
  }

  async cancel(threadId: string): Promise<void> {
    const run = this.runs.get(threadId);

    if (!run) throw new ThreadError("This conversation has no active run to stop.");
    run.controller.abort(new ThreadError("Run stopped by you."));

    for (const approval of run.approvals.values())
      approval.resolve({ decision: "deny", message: "The run was stopped.", interrupt: true });

    await run.finished;
  }

  async stop(threadId: string): Promise<void> {
    if (this.runs.has(threadId)) await this.cancel(threadId);
  }

  discardSessions(threadId: string): Promise<void> {
    return this.sessions.discard(threadId);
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
    await this.callbacks.snapshotChanged();
  }

  respond(
    threadId: string,
    approvalId: string,
    decision: "allow" | "deny",
    answers?: Readonly<Record<string, string>>,
    scope: "once" | "always" = "once",
    credentials?: CredentialAnswer,
  ): Promise<void> {
    return this.approvals.respond(threadId, approvalId, decision, answers, scope, credentials);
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

    await Promise.allSettled(this.settling);
    await this.sessions.close();
  }

  validate(
    mission: Mission | null,
    project: Project | null,
    prompt: string,
    requested: ThreadRunContext,
  ): Promise<LocatedSkill[]> {
    return validatePrompt(this.database, this.dataDirectory, mission, project, prompt, requested);
  }

  async steer(
    threadId: string,
    project: Project | null,
    prompt: string,
    requested: ThreadRunContext,
    skills: readonly LocatedSkill[],
    author?: Author,
    releases?: string,
  ): Promise<boolean> {
    const run = this.runs.get(threadId);
    const steering = run?.steering;
    const steer = steering?.session.steer;

    if (!run || run.ended || run.controller.signal.aborted || !steering || !steer) return false;

    const attachments = await this.attachments.stagedMetadata(requested.attachmentIds);

    const attached = await this.prompts.attachedContext(
      run.mission ?? { id: run.threadId, workspaces: [] },
      project,
      prompt,
      { mentions: requested.mentions, attachments },
      skills,
    );

    const heading = await this.heading(author, releases);

    const accepted = await runPromise(
      steering.projector.interject((previous) =>
        steer({
          prompt: `${heading === userHeading ? "" : `${heading}\n`}${prompt}${attached.section}`,
          userPrompt: prompt,
          images: attached.images,
        }).pipe(
          Effect.as(true),
          Effect.catch(() => Effect.succeed(false)),
          Effect.tap((accepted) =>
            accepted
              ? attempt(() =>
                  this.recordSteer(run, previous, prompt, requested, author, releases),
                ).pipe(Effect.tap(() => Effect.sync(() => steering.autoEffort?.steered(prompt))))
              : Effect.void,
          ),
        ),
      ),
    );

    if (accepted && (author === undefined || author.type === "person")) run.silent = false;

    return accepted;
  }

  private async recordSteer(
    run: LiveRun,
    previous: Reply,
    prompt: string,
    requested: ThreadRunContext,
    author: Author | undefined,
    releases: string | undefined,
  ): Promise<void> {
    if (previous.started)
      await this.emit(run, [await this.endResponse(run, previous.messageId, previous.text)]);

    await this.serialize(run, async () => {
      const events = await this.database
        .appendUserMessage(run.mission?.id ?? null, run.id, prompt, requested, author, releases)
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
    requested: ThreadRunContext,
    create: boolean,
    branches: ReadonlyMap<string, BranchChoice>,
    {
      author,
      releases,
      handsOff,
    }: {
      author?: Author;
      releases?: string;
      handsOff?: boolean;
    } = {},
  ): Promise<void> {
    const threadId = mission.id;

    if (this.stopping) throw new ThreadError("The local service is shutting down.");
    if (this.runs.has(threadId)) throw new ThreadError(activeRunMessage);

    const owner = await this.owner(mission);
    const reservation = Promise.withResolvers<void>();
    const run: MissionRun = {
      id: randomUUID(),
      mission,
      approvalMode: owner?.approvalMode === "ask" ? "ask" : mission.approvalMode,
      controller: new AbortController(),
      approvals: new Map(),
      finished: reservation.promise,
      events: Promise.resolve(),
      children: new Map(),
      ended: false,
      status: "preparing",
      startedAt: new Date().toISOString(),
      threadId,
      agent: owner ? botReference(owner) : undefined,
      agentName: owner?.name,
    };

    const events = await this.validate(mission, project, prompt, requested)
      .then((located) =>
        this.database
          .beginThreadRun(mission, run.id, prompt, create, requested, author, releases, handsOff)
          .then((recorded) => ({ located, recorded })),
      )
      .catch((cause: unknown) => {
        throw cause instanceof AttachmentUnavailableError
          ? new ThreadError(cause.message, cause.field)
          : cause;
      });

    const { located } = events;
    const heading = await this.heading(author, releases);

    this.launch(run, events.recorded, requested, reservation, (context) =>
      executeRun(this.execution, run, project, agent, prompt, context, located, branches, owner, {
        heading,
        userAuthored: author === undefined || author.type === "person",
      }),
    );
  }

  async reserveChat(
    chat: AgentChat,
    surroundings: ChatSurroundings,
    prompt: string,
    requested: ThreadRunContext,
    author?: Author,
    releases?: string,
    outcomes?: string,
  ): Promise<void> {
    const { threadId, bot } = chat;

    if (this.stopping) throw new ThreadError("The local service is shutting down.");
    if (this.runs.has(threadId)) throw new ThreadError(activeRunMessage);

    const reservation = Promise.withResolvers<void>();
    const run: LiveRun = {
      id: randomUUID(),
      mission: null,
      approvalMode: bot.approvalMode,
      controller: new AbortController(),
      approvals: new Map(),
      finished: reservation.promise,
      events: Promise.resolve(),
      children: new Map(),
      ended: false,
      status: "preparing",
      startedAt: new Date().toISOString(),
      threadId,
      agentName: bot.name,
      agent: botReference(bot),
      silent: await this.startsSilent(threadId, author, releases),
    };

    const located = await this.validate(null, null, prompt, requested);
    const recorded = await this.database
      .beginChatRun(threadId, run.id, prompt, requested, author, releases)
      .catch((cause: unknown) => {
        throw cause instanceof AttachmentUnavailableError
          ? new ThreadError(cause.message, cause.field)
          : cause;
      });

    const heading = await this.heading(author, releases);

    this.launch(run, recorded, requested, reservation, (context) =>
      executeChatRun(
        this.execution,
        run,
        chat,
        surroundings,
        prompt,
        context,
        located,
        heading,
        outcomes,
      ),
    );
  }

  private async startsSilent(
    threadId: string,
    author: Author | undefined,
    releases: string | undefined,
  ): Promise<boolean> {
    if (author?.type !== "bot" || releases === undefined) return author?.type === "chef";
    const message = await this.database.agentMessage(releases);

    return (
      message?.kind === "answer" &&
      (await this.database.exchangeStarter(threadId, message.exchangeId)) === "chef"
    );
  }

  private launch(
    run: LiveRun,
    recorded: ReadonlyArray<ThreadEvent>,
    requested: ThreadRunContext,
    reservation: PromiseWithResolvers<void>,
    execute: (context: MessageContext) => Promise<void>,
  ): void {
    const { threadId } = run;

    this.runs.set(threadId, run);
    const start = recorded.find((event) => event.type === "message-start");
    const context: MessageContext = messageContext(
      requested,
      (start?.type === "message-start" && start.context?.attachments) || [],
    );

    for (const event of recorded) this.callbacks.publish(event, threadId);
    const settling = execute(context)
      .then(reservation.resolve, reservation.reject)
      .finally(() =>
        this.track(run, () => {
          run.ended = true;
          run.steering = undefined;

          if (this.runs.get(threadId) === run) this.runs.delete(threadId);
        })
          .catch((cause: unknown) => this.callbacks.reportError(cause))
          .finally(() => this.settled?.(run)),
      );

    this.settling.add(settling);
    void settling.finally(() => this.settling.delete(settling));

    void run.finished.catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  private async currentApprovalMode(run: LiveRun): Promise<ApprovalMode> {
    const { agent } = agentRun(run);
    const [settings, bot] = await Promise.all([
      this.database.threadSettings(),
      agent?.botId ? this.database.bot(agent.botId) : null,
    ]);

    if (bot?.approvalMode === "ask") return "ask";
    if (run.mission?.approvalFromProject) return run.approvalMode;

    return strictestApprovalMode(run.approvalMode, threadApprovalMode(settings));
  }

  private async owner(mission: Mission): Promise<Bot | null> {
    if (mission.ownerBotId === null) return null;

    const owner = await this.database.bot(mission.ownerBotId);

    return owner && owner.archivedAt === null ? owner : null;
  }

  // SAFETY: the new Mission takes the settings the starting run uses now, which a later message may change, and the thread records it so the user can follow it.
  private missionsFor(run: LiveRun): AgentMissions {
    return {
      start: async (request) => {
        if (this.stopping) return refuse("The local service is shutting down.");
        const root = run.parent ?? run;
        const botId = root.agent?.botId ?? null;
        const from: MissionStarter | null = root.mission
          ? { type: "mission", mission: root.mission }
          : botId !== null
            ? { type: "agent-chat", botId }
            : null;

        if (!from) return refuse("Missions start from a Mission or an agent chat.");
        const started = await this.startMission(from, request).catch((cause: unknown) => {
          if (cause instanceof ThreadError || cause instanceof PluginError) return cause;

          throw cause;
        });

        if (started instanceof ThreadError || started instanceof PluginError)
          return refuse(started.message);

        await this.emit(run, [{ type: "mission-started", startedMissionId: started.id }]);

        return { text: JSON.stringify({ id: started.id, name: started.name }), isError: false };
      },
      handOff: (request) => this.ownerChange(run, { type: "hand-off", ...request }),
      takeOver: (request) => this.ownerChange(run, { type: "take-over", ...request }),
    };
  }

  private async ownerChange(run: LiveRun, request: OwnerRequest) {
    if (this.stopping) return refuse("The local service is shutting down.");
    const changed = await this.changeOwner(
      { botId: run.agent?.botId ?? null, missionId: (run.parent ?? run).mission?.id ?? null },
      request,
    ).catch((cause: unknown) => {
      if (cause instanceof ThreadError) return cause;

      throw cause;
    });

    return changed instanceof ThreadError
      ? refuse(changed.message)
      : {
          text: changed.text,
          isError: false,
          endsTurn: request.type === "hand-off" && changed.here && !run.parent,
        };
  }

  private async heading(author: Author | undefined, releases: string | undefined) {
    if (author?.type === "chef") return chefHeading;

    return author?.type === "bot" && releases !== undefined
      ? promptHeading(await this.database.agentMessage(releases))
      : userHeading;
  }

  private messagesFor(run: LiveRun): AgentMessages | undefined {
    const root = run.parent ?? run;
    const agent = root.agent;
    const delivery = this.agentMessages;
    const botId = agent?.botId ?? null;

    if (!delivery || !agent || botId === null || run.parent) return undefined;
    if (root.mission && root.mission.ownerBotId !== botId) return undefined;

    const from = {
      bot: { id: botId, name: agent.name },
      threadId: root.threadId,
      missionId: root.mission?.id ?? null,
    };

    const send = async (ask: boolean, deliver: () => Promise<AgentMessageResult>) => {
      if (this.stopping) return refuse("The local service is shutting down.");
      if (run.ended || run.controller.signal.aborted) return refuse("This run has stopped.");

      const result = await deliver().catch((cause: unknown): AgentMessageResult => {
        if (cause instanceof ThreadError) return { type: "refused", text: cause.message };

        throw cause;
      });

      if (result.type === "refused") return refuse(result.text);

      const { target, targetName, text, stop } = result;

      const sent = { type: "agent-message" as const, sender: agent, target, ask };

      await this.emit(run, [stop ? { ...sent, stopped: stop } : { ...sent, text }]);

      if (stop)
        return refuse(
          `Chef stopped this message, so nothing was sent: ${agentMessageStopReason(stop)}. A message from the user starts fresh; until then, don't message ${targetName} again.`,
        );

      return {
        text:
          target.type === "agent"
            ? `Sent to ${targetName}.${ask ? ` ${targetName}'s answer comes back to you here as a new message when its turn ends; end your turn instead of waiting.` : ""}`
            : `Posted in the Mission ${JSON.stringify(targetName)}.`,
        isError: false,
      };
    };

    return {
      toAgent: (request) => send(request.ask, () => delivery.toAgent(from, request)),
      toMission: (request) => send(false, () => delivery.toMission(from, request)),
    };
  }

  private async endResponse(run: LiveRun, messageId: string, text: string) {
    const images = await this.attachments.keepEmbeddedFiles(
      run.mission
        ? { kind: "mission", missionId: run.mission.id }
        : { kind: "chat", threadId: run.threadId },
      text,
    );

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

  private async track(run: LiveRun, update: () => void): Promise<boolean> {
    const root = run.parent ?? run;
    const before = this.activityOf(root);
    update();

    if (run.ended && run.mission && this.leases.get(run.mission.id) === run)
      this.leases.delete(run.mission.id);

    const after = this.activityOf(root);

    if (after === before) return false;

    await this.callbacks.snapshotChanged();

    return true;
  }

  private lease(run: LiveRun): string | null {
    if (run.readOnly || run.parent?.readOnly)
      return "This run is read-only: Chef refuses its commands and file edits. Read files with the read tools, and report what should change instead.";

    if (!run.mission) return null;
    const missionId = run.mission.id;
    const holder = this.leases.get(missionId);
    const owner = agentRun(run);

    if (holder === owner) return null;
    if (holder === undefined && !run.ended && !owner.ended) {
      this.leases.set(missionId, owner);

      return null;
    }

    return `${holder?.agentName ?? defaultAgentName} is changing this Mission's workspace right now, and only one run may change it at a time. Wait until it finishes, or ask the user to stop it, then try again. You can still read files meanwhile.`;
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

  private learn(run: LiveRun, input: Omit<AgentChangesInput, "runId">): Promise<boolean> {
    return this.serialize(run, async () => {
      const events = await this.database.recordAgentChanges({ ...input, runId: run.id });

      if (!events) return false;

      for (const event of events) this.callbacks.publish(event, run.threadId);

      if (input.instructions) await this.callbacks.snapshotChanged();

      return true;
    });
  }

  private async recordRuleProposal(run: MissionRun): Promise<void> {
    const rule = run.proposedRule;
    const botId = run.agent?.botId;

    if (rule === undefined || !botId) return;

    await this.serialize(run, async () => {
      const event = await this.database.proposeRule({
        id: randomUUID(),
        botId,
        missionId: run.mission.id,
        runId: run.id,
        rule,
      });

      this.callbacks.publish(event, run.threadId);
    }).catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  private emit(run: LiveRun, events: readonly EventBody[]): Promise<void> {
    return this.serialize(run, async () => {
      const committed: ThreadEvent[] = [];

      for (const event of events)
        committed.push(
          await this.database.appendThreadEvent({
            ...event,
            missionId: run.mission?.id ?? null,
            runId: run.id,
          }),
        );

      const status = committed.findLast((event) => event.type === "run-status");

      if (status?.type === "run-status" && status.status === "completed" && !run.parent)
        run.continues =
          run.mission !== null &&
          (await this.database.missionContinues(run.mission.id).catch((cause: unknown) => {
            this.callbacks.reportError(cause);

            return false;
          }));

      for (const event of committed) this.callbacks.publish(event, run.threadId);

      const changed =
        status?.type === "run-status"
          ? await this.track(run, () => {
              run.status = status.status;
            })
          : false;

      if (
        !changed &&
        run.mission &&
        committed.some(
          (event) => event.type === "approval-requested" || event.type === "approval-resolved",
        )
      )
        await this.callbacks.snapshotChanged();
    });
  }
}
