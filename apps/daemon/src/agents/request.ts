import type {
  ApprovalMode,
  ApprovalQuestion,
  Bot,
  BotSkills,
  CredentialRequest,
  EffortDirection,
  EffortLevel,
  HarnessId,
  RunUsage,
  ToolActivity,
} from "@chef/domain";

import type { McpScope } from "../engines/adapter/mcp";
import type { AccountRuntime } from "../engines/adapter/runtime";
import type { AgentCredentials } from "./credentials";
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
  credentials?: CredentialRequest;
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

export type ResultReply = { readonly status: "refused" | "next"; readonly text: string };

export interface AgentToolReply {
  readonly text: string;
  readonly isError: boolean;
  readonly endsTurn?: boolean;
}

export const refuse = (text: string): AgentToolReply => ({ text, isError: true });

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

export interface AgentManager {
  list(): Promise<AgentToolReply>;
  create(
    settings: Pick<AgentSettings, "name" | "title"> & Partial<AgentSettings>,
  ): Promise<AgentToolReply>;
  update(agent: string, patch: Partial<AgentSettings>, caller?: string): Promise<AgentToolReply>;
  remove(agent: string): Promise<AgentToolReply>;
}

export interface AgentModelRequest {
  readonly model?: string;
  readonly effort?: EffortLevel | "auto";
}

export interface AgentMissionRequest extends AgentModelRequest {
  readonly prompt: string;
  readonly projectId?: string | null;
  readonly subMission: boolean;
  readonly owner?: string | null;
}

// SAFETY: starts a Mission on behalf of the run that holds it, in a Mission or an agent chat; a sub-mission takes that run's Mission as its parent. projectId undefined keeps the starting Mission's Project and null starts it without one; owner undefined keeps the default owner and null starts it with no agent.
export interface AgentHandOffRequest extends AgentModelRequest {
  readonly mission?: string;
  readonly agent: string;
  readonly note: string;
}

export interface AgentTakeOverRequest {
  readonly mission?: string;
  readonly note: string;
}

export interface AgentMissions {
  start(request: AgentMissionRequest): Promise<AgentToolReply>;
  handOff(request: AgentHandOffRequest): Promise<AgentToolReply>;
  takeOver(request: AgentTakeOverRequest): Promise<AgentToolReply>;
}

export interface AgentMessageRequest {
  readonly message: string;
}

export interface AgentRules {
  add(rule: string): Promise<AgentToolReply>;
}

export interface AgentRuleProposals {
  propose(rule: string): Promise<AgentToolReply>;
}

export interface AgentMessages {
  toAgent(request: AgentMessageRequest & { agent: string; ask: boolean }): Promise<AgentToolReply>;
  toMission(request: AgentMessageRequest & { mission: string }): Promise<AgentToolReply>;
}

export interface AgentCollaborators {
  ask(agent: string): Promise<AgentToolReply>;
}

export interface AgentSubagentTask {
  readonly task: string;
  readonly readOnly: boolean;
}

export interface AgentSubagents {
  run(
    tasks: ReadonlyArray<AgentSubagentTask>,
    callId: string,
    signal: AbortSignal | undefined,
  ): Promise<AgentToolReply>;
  begin(callId: string, index: number, task: AgentSubagentTask): void;
  release(callId: string): void;
}

export interface AgentInterfaces {
  readonly reference: string;
  readonly limit: number;
  readonly validate: (program: string) => string | undefined;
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
  runtime: AccountRuntime;
  transcript?: () => Promise<string>;
  environment: Readonly<Record<string, string | undefined>>;
  model: string | null;
  effort: EffortLevel | null;
  approvalMode?: ApprovalMode;
  prompt: string;
  standingContext?: string;
  // SAFETY: the user's own text, before Chef wraps it with context; an engine reads it only to recognize its own commands, never as the turn's prompt.
  userPrompt?: string;
  images?: ReadonlyArray<AgentImage>;
  cwd: string;
  protectedDirectories?: readonly string[];
  untrustedWorkspace?: boolean;
  resume: string | null;
  resumeAt?: string | null;
  signal: AbortSignal;
  schema?: { readonly [key: string]: Json };
  onResult?(result: Json): ResultReply | undefined;
  systemPrompt?: string;
  instructions?: string;
  onSession?(sessionId: string): Promise<void>;
  onText?(text: string): Promise<void>;
  onThinking?(text: string): Promise<void>;
  onToolActivity?(activity: ToolActivity): Promise<void>;
  onUsage?(report: RunUsage | null, sessionId: string | null): Promise<void>;
  onApproval(request: AgentApprovalRequest): Promise<AgentApprovalDecision>;
  tools?: readonly string[];
  interfaces?: AgentInterfaces;
  effortControl?: AgentEffortControl;
  messaging?: boolean;
  silent?: () => boolean;
  spoken?: boolean;
  mcp?: McpScope;
  skills?: BotSkills;
  agentManager?: AgentManager;
  missions?: AgentMissions;
  messages?: AgentMessages;
  collaborators?: AgentCollaborators;
  subagents?: AgentSubagents;
  credentials?: AgentCredentials;
  rules?: AgentRules;
  ruleProposals?: AgentRuleProposals;
  agentSkills?: string;
  // SAFETY: a thread's run keeps its engine session open for the thread's next run; any other run closes its session when it ends.
  keep?: SessionKeep;
}
