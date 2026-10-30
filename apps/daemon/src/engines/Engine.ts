import type {
  AgentAccount,
  AgentAccountStatus,
  AgentAccountUsage,
  AgentModel,
  ApprovalMode,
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
import type { DetectedEngine } from "./EngineDetect";
import type { EngineOptionUnsupported } from "./EngineOptions";

export type { EngineCapabilities };

export type EngineKind =
  | "claude-code"
  | "codex"
  | "opencode"
  | "pi"
  | "omp"
  | "opencode-acp"
  | "custom-acp";

export interface ResumeToken {
  readonly engine: EngineKind;
  readonly value: string;
  readonly cwd?: string;
  // SAFETY: set after a rewind; only engines with the session.rewind capability are handed one.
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
  readonly executable: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly launchArguments: readonly string[];
  readonly workspace: {
    readonly cwd: string;
    readonly additionalDirectories: string[];
    readonly protectedDirectories?: readonly string[];
  };
  readonly options: {
    readonly model: AgentRequest["model"];
    readonly effort: AgentRequest["effort"];
    readonly fastMode: boolean;
    readonly planMode?: boolean;
    readonly approvalMode?: ApprovalMode;
    readonly autoCompactWindow: number | null;
  };
  readonly resume: Option.Option<ResumeToken>;
  readonly delegate?: AgentDelegate;
  readonly systemPrompt?: string;
  readonly tools?: readonly string[];
  readonly schema?: AgentRequest["schema"];
}

export interface TurnInput {
  readonly prompt: string;
  readonly images?: ReadonlyArray<AgentImage>;
}

export interface EngineRunOptions {
  readonly model: AgentRequest["model"];
  readonly effort: AgentRequest["effort"];
}

export interface EngineSession {
  readonly events: Stream.Stream<EngineEvent, EngineError>;
  readonly startTurn: (input: TurnInput) => Effect.Effect<void, EngineProtocolError>;
  readonly steer?: (input: TurnInput) => Effect.Effect<void, EngineError>;
  readonly setOptions?: (options: EngineRunOptions) => Effect.Effect<void, EngineError>;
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
  readonly executable: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly launchArguments: readonly string[];
  readonly workspace: { readonly cwd: string; readonly additionalDirectories: string[] };
  readonly options: {
    readonly model: AgentRequest["model"];
    readonly effort: AgentRequest["effort"];
    readonly autoCompactWindow: number | null;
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
  readonly executable: string;
  readonly environment: NodeJS.ProcessEnv;
  readonly cwd: string;
  readonly signal: AbortSignal;
}

export interface EngineLoginTarget {
  readonly executable: string;
  readonly arguments: readonly string[];
  readonly environment: NodeJS.ProcessEnv;
}

export interface EngineAccounts {
  readonly supportsProfiles: boolean;
  readonly profileSubscription: string | null;
  readonly profileDirectories: readonly string[];
  readonly profileEnvironment: (
    directory: string,
    inherited: NodeJS.ProcessEnv,
  ) => Promise<NodeJS.ProcessEnv | null>;
  readonly detect: (
    environment: NodeJS.ProcessEnv,
    binaryPath: string | null,
  ) => Promise<DetectedEngine>;
  readonly authStatus: (
    account: AgentAccount,
    environment: NodeJS.ProcessEnv,
    detected: DetectedEngine,
  ) => Promise<AgentAccountStatus>;
  readonly models: (
    input: EngineProbeInput,
  ) => Promise<{ models: AgentModel[]; defaultModel: string | null } | null>;
  readonly usage: (input: EngineProbeInput) => Promise<Omit<AgentAccountUsage, "agentAccountId">>;
  readonly loginTarget:
    | ((executable: string, environment: NodeJS.ProcessEnv) => EngineLoginTarget)
    | null;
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
  // SAFETY: optional because only engines that keep processes beyond a Run (shared servers) need it; the daemon runs it on shutdown so those processes don't keep it alive.
  readonly stop?: Effect.Effect<void>;
}
