import type { AgentChangesInput, Database } from "@chef/database";
import type {
  AgentReference,
  ChildRunKind,
  Mission,
  ThreadEvent,
  ThreadStatus,
} from "@chef/domain";

import type { CredentialVault } from "../agents/credentials";
import type { LiveSessions } from "../agents/live-sessions";
import type {
  AgentManager,
  AgentMessages,
  AgentMissions,
  AgentRuleProposals,
  AgentRules,
} from "../agents/request";
import type { runEngineTurn } from "../agents/run";
import { EngineConnectionLost, type EngineSession } from "../engines/engine";
import type { Generate } from "../generation/generation";
import type { AgentService } from "./agent-service";
import type { ApprovalBroker, ApprovalRun } from "./approvals/approval-broker";
import type { AutoEffortMonitor } from "./auto-effort-monitor";
import type { Coalescing, EventBody, EventProjector } from "./event-projector";
import type { PromptAssembler } from "./prompt-assembler";

export interface LiveRun extends ApprovalRun<LiveRun> {
  finished: Promise<void>;
  events: Promise<void>;
  parent?: LiveRun;
  children: Map<string, LiveRun>;
  status: ThreadStatus;
  readonly startedAt: string;
  readonly threadId: string;
  readonly kind?: ChildRunKind;
  // SAFETY: a read-only run never gets a command or a file edit; its children inherit it.
  readonly readOnly?: boolean;
  readonly delegator?: LiveRun;
  // SAFETY: the agent answering in the run; a root run without one answers as the default agent.
  readonly agent?: AgentReference;
  silent?: boolean;
  continues?: boolean;
  proposedRule?: string;
  steering?: { session: EngineSession; projector: EventProjector; autoEffort?: AutoEffortMonitor };
}

export type MissionRun = LiveRun & { mission: Mission };

export interface ThreadCallbacks {
  publish(event: ThreadEvent, threadId: string): void;
  snapshotChanged(): Promise<void>;
  reportError(cause: unknown): void;
}

export interface RunHost {
  readonly database: Database;
  readonly dataDirectory: string;
  readonly callbacks: ThreadCallbacks;
  readonly generate: Generate;
  readonly prompts: PromptAssembler;
  readonly runTurn: typeof runEngineTurn;
  readonly sessions: LiveSessions;
  readonly credentials?: CredentialVault;
  readonly coalescing?: Coalescing;
  readonly approvals: ApprovalBroker<LiveRun>;
  readonly agents: AgentService;
  readonly agentManager: AgentManager;
  missions(run: LiveRun): AgentMissions;
  messages(run: LiveRun): AgentMessages | undefined;
  rules(run: LiveRun, botId: string): AgentRules;
  ruleProposals(run: LiveRun, botId: string): AgentRuleProposals;
  recordRuleProposal(run: MissionRun): Promise<void>;
  learn(run: LiveRun, input: Omit<AgentChangesInput, "runId">): Promise<boolean>;
  closing(): boolean;
  emit(run: LiveRun, events: readonly EventBody[]): Promise<void>;
  compacted(run: LiveRun): Promise<void>;
  endResponse(run: LiveRun, messageId: string, text: string): Promise<EventBody>;
  exclusively<T>(missionId: string, work: () => Promise<T>): Promise<T>;
  steerable(run: LiveRun): void;
}

export function runFailure(
  run: Pick<LiveRun, "controller">,
  closing: () => boolean,
  cause: unknown,
  fallback: string,
): {
  status: "interrupted" | "cancelled" | "failed";
  message: string;
  reason?: "connection";
} {
  const message = (cause instanceof Error ? cause.message : fallback).slice(0, 4096);

  if (run.controller.signal.aborted)
    return { status: closing() ? "interrupted" : "cancelled", message };

  return cause instanceof EngineConnectionLost
    ? { status: "failed", message, reason: "connection" }
    : { status: "failed", message };
}
