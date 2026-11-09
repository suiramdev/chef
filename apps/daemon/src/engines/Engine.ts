import type {
  AgentAccount,
  AgentAccountStatus,
  AgentModel,
  ApprovalMode,
  EffortLevel,
  EngineCapabilities,
  RunUsage,
  ToolActivity,
} from "@chef/domain";
import { Data, type Effect, type Option, type Scope, type Stream } from "effect";

import type {
  AgentApprovalDecision,
  AgentApprovalRequest,
  AgentDelegate,
  AgentImage,
  AgentRequest,
} from "../agents";
import type { EngineOptionUnsupported } from "./EngineOptions";
import type { McpScope } from "./pi/PiMcp";
import type { PiAccountRuntime } from "./pi/PiRuntime";

export interface DetectedEngine {
  readonly available: boolean;
  readonly version: string | null;
  readonly message: string | null;
}

export type { EngineCapabilities };

export type EngineKind = "pi";

export interface ResumeToken {
  readonly engine: EngineKind;
  readonly value: string;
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
  | { readonly type: "turn.started" }
  | { readonly type: "message.delta"; readonly text: string }
  | { readonly type: "reasoning.delta"; readonly text: string }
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
  | {
      readonly type: "notice";
      readonly level: "info" | "warning" | "error";
      readonly text: string;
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

export type EngineError =
  | EngineUnavailable
  | EngineProtocolError
  | EngineTurnFailed
  | EngineOptionUnsupported;

export interface OpenSessionInput {
  readonly pi: PiAccountRuntime;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly workspace: { readonly cwd: string; readonly protectedDirectories?: readonly string[] };
  readonly options: {
    readonly model: AgentRequest["model"];
    readonly effort: AgentRequest["effort"];
    readonly approvalMode?: ApprovalMode;
  };
  readonly resume: Option.Option<ResumeToken>;
  readonly delegate?: AgentDelegate;
  readonly mcp?: McpScope;
  readonly systemPrompt?: string;
  readonly tools?: readonly string[];
  readonly schema?: AgentRequest["schema"];
}

export interface TurnInput {
  readonly prompt: string;
  // SAFETY: the user's own text, before Chef wraps it with context; an engine reads it only to recognize its own commands, never as the turn's prompt.
  readonly userPrompt?: string;
  readonly images?: ReadonlyArray<AgentImage>;
}

export interface EngineRunOptions {
  readonly model: AgentRequest["model"];
  readonly effort: AgentRequest["effort"];
}

// SAFETY: changes the effort of the turn already running, from its next model request, without restarting it. It is offered only where the change keeps the prompt cache (a per-message effort control on the wire); elsewhere `supported` is false and `apply` changes nothing, so the caller leaves the level to the next turn.
export interface TurnEffortControl {
  readonly supported: Effect.Effect<boolean>;
  // SAFETY: true when the running turn takes the new level; false, with nothing changed, when no turn is running or the active model can't keep its cache.
  readonly apply: (effort: EffortLevel) => Effect.Effect<boolean, EngineError>;
}

export interface EngineSession {
  readonly events: Stream.Stream<EngineEvent, EngineError>;
  readonly startTurn: (input: TurnInput) => Effect.Effect<void, EngineProtocolError>;
  readonly steer?: (input: TurnInput) => Effect.Effect<void, EngineError>;
  readonly setOptions?: (options: EngineRunOptions) => Effect.Effect<void, EngineError>;
  readonly turnEffort?: TurnEffortControl;
  readonly interrupt: (reason?: AbortSignal["reason"]) => Effect.Effect<void>;
  readonly respond: (
    requestId: EngineRequestId,
    response: Effect.Effect<EngineResponse, unknown>,
  ) => Effect.Effect<void, EngineError>;
  readonly resumeToken: Effect.Effect<Option.Option<ResumeToken>>;
}

export type GenerateKind = "title" | "rephrase" | "draft" | "commit-message" | "cook-assistant";

export type GenerationProgress = Extract<
  EngineEvent,
  { readonly type: "generation.started" | "usage.reported" }
>;

export interface GenerateInput {
  readonly kind: GenerateKind;
  readonly pi: PiAccountRuntime;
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
  readonly pi: PiAccountRuntime;
  readonly signal: AbortSignal;
}

export interface EngineAccounts {
  readonly detect: () => Promise<DetectedEngine>;
  readonly authStatus: (
    account: AgentAccount,
    detected: DetectedEngine,
    pi: PiAccountRuntime,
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
