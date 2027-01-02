import type {
  AgentAccount,
  AgentAccountStatus,
  AgentModel,
  AgentTask,
  ApprovalMode,
  BotSkills,
  EffortLevel,
  EngineCapabilities,
  ContextUsage,
  RunUsage,
  ToolActivity,
} from "@chef/domain";
import { Data, type Effect, type Option, type Scope, type Stream } from "effect";

import type { AgentCredentials } from "../agents/credentials";
import type {
  AgentApprovalDecision,
  AgentApprovalRequest,
  AgentCollaborators,
  AgentEffortControl,
  AgentImage,
  AgentInterfaces,
  AgentManager,
  AgentMissions,
  AgentMessages,
  AgentRequest,
  AgentRuleProposals,
  AgentRules,
  AgentSubagents,
} from "../agents/request";
import type { McpScope } from "./adapter/mcp";
import type { AccountRuntime } from "./adapter/runtime";
import type { EngineOptionUnsupported } from "./options";

export interface DetectedEngine {
  readonly available: boolean;
  readonly version: string | null;
  readonly message: string | null;
}

export type { EngineCapabilities };

export type EngineKind = "chef";

export interface ResumeToken {
  readonly engine: EngineKind;
  readonly value: string;
  // SAFETY: set only after a rewind; the session continues from this checkpoint instead of its latest entry.
  readonly resumeAt?: string;
}

export type EngineRequestId = string;

export type EngineResponse = AgentApprovalDecision;

export type ToolKind =
  | "read"
  | "edit"
  | "delete"
  | "move"
  | "search"
  | "execute"
  | "think"
  | "fetch"
  | "other";

export type EngineEvent =
  | { readonly type: "session.ready"; readonly resumeToken: ResumeToken }
  | {
      readonly type: "session.checkpoint";
      readonly sessionId: string;
      readonly checkpoint: string;
    }
  | { readonly type: "turn.started" }
  | { readonly type: "message.delta"; readonly text: string }
  | { readonly type: "message.drafted"; readonly callId: string; readonly text: string }
  | {
      readonly type: "message.sent";
      readonly text: string;
      readonly workDone?: boolean;
      readonly callId?: string;
    }
  | { readonly type: "reasoning.delta"; readonly text: string }
  | {
      readonly type: "interface.started";
      readonly callId: string;
      readonly title?: string;
    }
  | { readonly type: "interface.delta"; readonly callId: string; readonly text: string }
  | {
      readonly type: "interface.shown";
      readonly interfaceId: string;
      readonly callId: string;
      readonly title: string;
      readonly program: string;
    }
  | { readonly type: "interface.withdrawn"; readonly callId: string }
  | { readonly type: "tasks.updated"; readonly tasks: ReadonlyArray<AgentTask> }
  | { readonly type: "tool.updated"; readonly activity: ToolActivity; readonly kind?: ToolKind }
  | {
      readonly type: "approval.requested";
      readonly requestId: EngineRequestId;
      readonly request: AgentApprovalRequest;
    }
  | { readonly type: "generation.started"; readonly sessionId: string | null }
  | {
      readonly type: "usage.reported";
      readonly report: RunUsage;
      readonly sessionId: string | null;
      readonly cumulative?: boolean;
    }
  | { readonly type: "context.measured"; readonly usage: ContextUsage | null }
  | {
      readonly type: "notice";
      readonly level: "info" | "warning" | "error";
      readonly text: string;
      readonly source?: "chef";
    }
  | {
      readonly type: "turn.completed";
      readonly structuredOutput: unknown;
      readonly status?: "completed" | "interrupted" | "failed";
      readonly error?: string;
    };

export class EngineUnavailable extends Data.TaggedError("EngineUnavailable")<{
  readonly message: string;
  readonly reason?: "unsupported-api";
  readonly found?: string;
  readonly supported?: string;
}> {}

export class EngineProtocolError extends Data.TaggedError("EngineProtocolError")<{
  readonly message: string;
}> {}

export class EngineTurnFailed extends Data.TaggedError("EngineTurnFailed")<{
  readonly cause: unknown;
}> {}

export class EngineConnectionLost extends Data.TaggedError("EngineConnectionLost")<{
  readonly message: string;
}> {}

export type EngineError =
  | EngineUnavailable
  | EngineProtocolError
  | EngineTurnFailed
  | EngineOptionUnsupported;

export interface OpenSessionInput {
  readonly runtime: AccountRuntime;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly workspace: {
    readonly cwd: string;
    readonly protectedDirectories?: readonly string[];
    readonly untrusted?: boolean;
  };
  readonly options: {
    readonly model: AgentRequest["model"];
    readonly effort: AgentRequest["effort"];
    readonly approvalMode?: ApprovalMode;
  };
  readonly resume: Option.Option<ResumeToken>;
  readonly interfaces?: AgentInterfaces;
  readonly effortControl?: AgentEffortControl;
  readonly messaging?: boolean;
  readonly mcp?: McpScope;
  readonly transcript?: () => Promise<string>;
  readonly skills?: BotSkills;
  readonly agentManager?: AgentManager;
  readonly missions?: AgentMissions;
  readonly messages?: AgentMessages;
  readonly collaborators?: AgentCollaborators;
  readonly subagents?: AgentSubagents;
  readonly credentials?: AgentCredentials;
  readonly rules?: AgentRules;
  readonly ruleProposals?: AgentRuleProposals;
  readonly agentSkills?: string;
  readonly systemPrompt?: string;
  readonly instructions?: string;
  readonly tools?: readonly string[];
  readonly schema?: AgentRequest["schema"];
  readonly onResult?: AgentRequest["onResult"];
  readonly onCompacting?: (compacting: boolean) => void;
}

export interface TurnInput {
  readonly prompt: string;
  readonly standingContext?: string;
  // SAFETY: the user's own text, before Chef wraps it with context; an engine reads it only to recognize its own commands, never as the turn's prompt.
  readonly userPrompt?: string;
  readonly images?: ReadonlyArray<AgentImage>;
  readonly silent?: () => boolean;
  readonly spoken?: boolean;
}

export interface EngineRunOptions {
  readonly model: AgentRequest["model"];
  readonly effort: AgentRequest["effort"];
}

export interface TurnEffortControl {
  readonly keepsPromptCache: Effect.Effect<boolean>;
  readonly applyToRunningTurn: (effort: EffortLevel) => Effect.Effect<boolean, EngineError>;
}

// SAFETY: a session runs one turn at a time and may run many; `events` streams the latest started turn and ends with it.
export interface EngineSession {
  readonly events: Stream.Stream<EngineEvent, EngineError>;
  readonly startTurn: (input: TurnInput) => Effect.Effect<void, EngineProtocolError>;
  readonly steer?: (input: TurnInput) => Effect.Effect<void, EngineError>;
  readonly setOptions?: (options: EngineRunOptions) => Effect.Effect<void, EngineError>;
  readonly turnEffort?: TurnEffortControl;
  readonly compactIdle?: Effect.Effect<boolean, unknown>;
  readonly interrupt: (reason?: AbortSignal["reason"]) => Effect.Effect<void>;
  readonly respond: (
    requestId: EngineRequestId,
    response: Effect.Effect<EngineResponse, unknown>,
  ) => Effect.Effect<void, EngineError>;
  readonly resumeToken: Effect.Effect<Option.Option<ResumeToken>>;
  // SAFETY: true once a turn ended cleanly and nothing of it still runs, so the session can take another turn.
  readonly reusable: Effect.Effect<boolean>;
  // SAFETY: whether what the session read from the workspace when it opened (AGENTS.md and the like) is still on disk; it reads the disk, so it is checked only before reusing the session.
  readonly contextCurrent: Effect.Effect<boolean>;
  readonly transcriptBytes?: Effect.Effect<number>;
}

export type GenerateKind =
  | "title"
  | "rephrase"
  | "draft"
  | "commit-message"
  | "cook-assistant"
  | "prompt-suggestion";

export type GenerationProgress = Extract<
  EngineEvent,
  { readonly type: "generation.started" | "usage.reported" }
>;

export interface GenerateInput {
  readonly kind: GenerateKind;
  readonly runtime: AccountRuntime;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly workspace: { readonly cwd: string };
  readonly options: {
    readonly model: AgentRequest["model"];
    readonly effort: AgentRequest["effort"];
  };
  readonly prompt: string;
  readonly images?: ReadonlyArray<AgentImage>;
  readonly systemPrompt?: string;
  readonly schema: NonNullable<AgentRequest["schema"]>;
  readonly tools: readonly string[];
  readonly toolDenial: { readonly message: string; readonly interrupt?: boolean };
  readonly progress: (event: GenerationProgress) => Effect.Effect<void, unknown>;
}

export interface GenerateResult {
  readonly structuredOutput: unknown;
  readonly usage: RunUsage | null;
  readonly sessionId: string | null;
}

export interface EngineProbeInput {
  readonly runtime: AccountRuntime;
  readonly signal: AbortSignal;
}

export interface EngineAccounts {
  readonly detect: () => Promise<DetectedEngine>;
  readonly authStatus: (
    account: AgentAccount,
    detected: DetectedEngine,
    runtime: AccountRuntime,
  ) => Promise<AgentAccountStatus>;
  readonly models: (input: EngineProbeInput) => Promise<{
    models: AgentModel[];
    defaultModel: string | null;
    hasClassifier?: boolean;
  } | null>;
}

export interface EngineDriver {
  readonly kind: EngineKind;
  readonly displayName: string;
  readonly capabilities: EngineCapabilities;
  readonly openSession: (
    input: OpenSessionInput,
  ) => Effect.Effect<EngineSession, EngineError, Scope.Scope>;
  readonly generate: (input: GenerateInput) => Effect.Effect<GenerateResult, EngineError>;
  readonly accounts: EngineAccounts;
}
