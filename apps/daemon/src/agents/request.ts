import type {
  ApprovalMode,
  ApprovalQuestion,
  Bot,
  BotSkills,
  EffortDirection,
  EffortLevel,
  HarnessId,
  RunUsage,
  ToolActivity,
} from "@chef/domain";

import type { PiAccountRuntime } from "../engines/pi/account-runtime";
import type { McpScope } from "../engines/pi/mcp";
import type { SessionKeep } from "./live-sessions";

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

export type AgentApprovalAction =
  | { kind: "command"; command: string }
  | { kind: "file-edit"; path: string };

export interface AgentApprovalRequest {
  toolName: string;
  input: string;
  callId?: string;
  questions?: readonly ApprovalQuestion[];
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

export interface AgentToolReply {
  readonly text: string;
  readonly isError: boolean;
}

export interface AgentDelegate {
  description: string;
  autoEffortLevels?: readonly EffortLevel[];
  run(
    mission: string,
    tools: readonly string[] | undefined,
    signal: AbortSignal | undefined,
    effort?: EffortLevel,
  ): Promise<AgentToolReply>;
}

// SAFETY: lets an agent consult another agent of its chat; the consulted agent answers in a child run the chat folds away, and only its answer comes back as the tool result.
export interface AgentConsult {
  description: string;
  roster: readonly string[];
  ask(agent: string, message: string, signal: AbortSignal | undefined): Promise<AgentToolReply>;
}

export type AgentSettings = Pick<
  Bot,
  | "name"
  | "title"
  | "description"
  | "instructions"
  | "model"
  | "effort"
  | "approvalMode"
  | "availability"
  | "skills"
  | "mcpServers"
>;

// SAFETY: lets an agent list, create, edit and delete Chef's agents (bots) on the user's behalf; an agent is found by its current name, case-insensitively, and every reply is text for the model, an error when nothing changed.
export interface AgentManager {
  list(): Promise<AgentToolReply>;
  create(
    settings: Pick<AgentSettings, "name" | "title"> & Partial<AgentSettings>,
  ): Promise<AgentToolReply>;
  update(agent: string, patch: Partial<AgentSettings>): Promise<AgentToolReply>;
  remove(agent: string): Promise<AgentToolReply>;
}

export interface AgentEffortControl {
  request(direction: EffortDirection, reason: string): Promise<AgentToolReply>;
}

export const agentImageMediaTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

export interface AgentImage {
  mediaType: (typeof agentImageMediaTypes)[number];
  base64: string;
}

export interface AgentRequest {
  harnessId: HarnessId;
  pi: PiAccountRuntime;
  environment: Readonly<Record<string, string | undefined>>;
  model: string | null;
  effort: EffortLevel | null;
  approvalMode?: ApprovalMode;
  prompt: string;
  // SAFETY: the user's own text, before Chef wraps it with context; an engine reads it only to recognize its own commands (a Pi extension's /name), never as the turn's prompt.
  userPrompt?: string;
  images?: ReadonlyArray<AgentImage>;
  cwd: string;
  protectedDirectories?: readonly string[];
  resume: string | null;
  resumeAt?: string | null;
  signal: AbortSignal;
  schema?: { readonly [key: string]: Json };
  systemPrompt?: string;
  // SAFETY: added after the engine's own system prompt, never replacing it, so a bot keeps the engine's tool guidance.
  instructions?: string;
  onSession?(sessionId: string): Promise<void>;
  onText?(text: string): Promise<void>;
  onThinking?(text: string): Promise<void>;
  onToolActivity?(activity: ToolActivity): Promise<void>;
  onUsage?(report: RunUsage | null, sessionId: string | null): Promise<void>;
  onApproval(request: AgentApprovalRequest): Promise<AgentApprovalDecision>;
  tools?: readonly string[];
  delegate?: AgentDelegate;
  agents?: AgentConsult;
  effortControl?: AgentEffortControl;
  // SAFETY: the agent talks to the user through send_message, one chat message per call; set only for runs that answer the user in the chat.
  messaging?: boolean;
  mcp?: McpScope;
  // SAFETY: which of Chef's skills the session loads; a bot's runs pass the bot's choice, every other run loads them all.
  skills?: BotSkills;
  agentManager?: AgentManager;
  // SAFETY: a thread's run keeps its engine session open for the thread's next run; any other run closes its session when it ends.
  keep?: SessionKeep;
}
