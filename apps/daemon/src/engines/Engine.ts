import type { ApprovalMode, RunUsage, ToolActivity } from "@chef/domain";
import { Data, type Effect, type Option, type Scope, type Stream } from "effect";

import type {
  AgentApprovalDecision,
  AgentApprovalRequest,
  AgentDelegate,
  AgentImage,
  AgentRequest,
} from "../agents";

export type EngineKind = "claude-code" | "pi";

export interface ResumeToken {
  readonly engine: EngineKind;
  readonly value: string;
  readonly cwd?: string;
}

export interface EngineCapabilities {
  readonly session: {
    readonly resume: boolean;
    readonly resumeRequiresCwd: boolean;
    readonly fork: boolean;
    readonly list: boolean;
    readonly process: "per-turn" | "per-session" | "shared-server";
  };
  readonly turns: { readonly interrupt: boolean; readonly steer: boolean; readonly queue: boolean };
  readonly streaming: {
    readonly text: boolean;
    readonly reasoning: boolean;
    readonly toolInput: boolean;
  };
  readonly approvals: {
    readonly enforcement: "native" | "none";
    readonly command: boolean;
    readonly fileEdit: boolean;
    readonly questions: boolean;
    readonly planMode: boolean;
  };
  readonly options: {
    readonly modelSelection: boolean;
    readonly effort: boolean;
    readonly fastMode: boolean;
    readonly autoCompactWindow: boolean;
  };
  readonly usage: {
    readonly tokens: boolean;
    readonly cost: "engine" | "none";
    readonly quotaWindows: boolean;
  };
  readonly tools: {
    readonly mcpInjection: boolean;
    readonly structuredOutput: boolean;
    readonly images: boolean;
    readonly restrictTools: boolean;
  };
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
}> {}

export class EngineProtocolError extends Data.TaggedError("EngineProtocolError")<{
  readonly message: string;
}> {}

export class EngineTurnFailed extends Data.TaggedError("EngineTurnFailed")<{
  readonly cause: unknown;
}> {}

export class EngineOptionUnsupported extends Data.TaggedError("EngineOptionUnsupported")<{
  readonly option: string;
  readonly message: string;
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

export interface EngineSession {
  readonly events: Stream.Stream<EngineEvent, EngineError>;
  readonly startTurn: (input: TurnInput) => Effect.Effect<void, EngineProtocolError>;
  readonly interrupt: (reason?: AbortSignal["reason"]) => Effect.Effect<void>;
  readonly respond: (
    requestId: EngineRequestId,
    response: Effect.Effect<EngineResponse, unknown>,
  ) => Effect.Effect<void, EngineError>;
  readonly resumeToken: Effect.Effect<Option.Option<ResumeToken>>;
}

export interface EngineDriver {
  readonly kind: EngineKind;
  readonly displayName: string;
  readonly capabilities: EngineCapabilities;
  readonly openSession: (
    input: OpenSessionInput,
  ) => Effect.Effect<EngineSession, EngineError, Scope.Scope>;
}
