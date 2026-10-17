import type {
  ApprovalQuestion,
  EffortLevel,
  HarnessId,
  RunUsage,
  ToolActivity,
} from "@chef/domain";

import { runClaude } from "./claude";

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

export type AgentApprovalAction =
  | { kind: "command"; command: string }
  | { kind: "file-edit"; path: string };

export interface AgentApprovalRequest {
  toolName: string;
  input: string;
  callId?: string;
  questions?: readonly ApprovalQuestion[];
  plan?: string;
  action?: AgentApprovalAction;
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

export const agentImageMediaTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

export interface AgentImage {
  mediaType: (typeof agentImageMediaTypes)[number];
  base64: string;
}

export interface AgentRequest {
  harnessId: HarnessId;
  executable: string;
  environment: Readonly<Record<string, string | undefined>>;
  model: string | null;
  effort: EffortLevel | null;
  fastMode: boolean;
  planMode?: boolean;
  launchArguments: readonly string[];
  autoCompactWindow: number | null;
  prompt: string;
  images?: ReadonlyArray<AgentImage>;
  cwd: string;
  directories: string[];
  protectedDirectories?: readonly string[];
  resume: string | null;
  signal: AbortSignal;
  schema?: { readonly [key: string]: Json };
  systemPrompt?: string;
  onSession?(sessionId: string): Promise<void>;
  onText?(text: string): Promise<void>;
  onThinking?(text: string): Promise<void>;
  onToolActivity?(activity: ToolActivity): Promise<void>;
  onUsage?(report: RunUsage | null, sessionId: string | null): Promise<void>;
  onApproval(request: AgentApprovalRequest): Promise<AgentApprovalDecision>;
  tools?: readonly string[];
  delegate?: AgentDelegate;
}

export function runAgent(request: AgentRequest): Promise<AgentResult> {
  if (request.harnessId === "claude") return runClaude(request);

  throw new Error(`This Chef build has no conversation adapter for ${request.harnessId}.`);
}
