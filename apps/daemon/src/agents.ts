import type { ApprovalQuestion, HarnessId, RunUsage, ToolActivity } from "@chef/domain";

import { runClaude } from "./claude";
import { runCodex } from "./codex";

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

export interface AgentApprovalRequest {
  toolName: string;
  /** Opaque JSON prepared by the adapter for Chef's durable approval record. */
  input: string;
  callId?: string;
  questions?: readonly (ApprovalQuestion & { readonly id: string })[];
  signal: AbortSignal;
}

export interface AgentApprovalDecision {
  decision: "allow" | "deny";
  answers?: Readonly<Record<string, string>>;
  message?: string;
  interrupt?: boolean;
}

export interface AgentResult {
  structuredOutput?: unknown;
}

export interface AgentDelegate {
  description: string;
  run(
    task: string,
    tools: readonly string[] | undefined,
    signal: AbortSignal | undefined,
  ): Promise<{ text: string; isError: boolean }>;
}

export interface AgentRequest {
  harnessId: HarnessId;
  executable: string;
  /** Full native profile environment, including deliberately absent or empty selectors. */
  environment: Readonly<Record<string, string | undefined>>;
  prompt: string;
  cwd: string;
  directories: string[];
  /** Excludes every Project checkout/workspace from native repository configuration discovery. */
  untrustedDirectories: readonly string[];
  protectedDirectories?: readonly string[];
  resume: string | null;
  signal: AbortSignal;
  schema?: { readonly [key: string]: Json };
  onSession?(sessionId: string): Promise<void>;
  onText?(text: string): Promise<void>;
  onToolActivity?(activity: ToolActivity): Promise<void>;
  onUsage?(report: RunUsage | null, sessionId: string | null): Promise<void>;
  onApproval(request: AgentApprovalRequest): Promise<AgentApprovalDecision>;
  /** A restricted tool set is only used by Chef's supervised child Runs. */
  tools?: readonly string[];
  /** Children never receive this callback, so only their parent can delegate. */
  delegate?: AgentDelegate;
}

/** Dispatch only to an implemented adapter, never silently substitute another harness. */
export function runAgent(request: AgentRequest): Promise<AgentResult> {
  if (request.harnessId === "claude") return runClaude(request);
  if (request.harnessId === "codex") return runCodex(request);

  throw new Error(`This Chef build has no conversation adapter for ${request.harnessId}.`);
}
