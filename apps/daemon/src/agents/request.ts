import type {
  ApprovalMode,
  ApprovalQuestion,
  Bot,
  BotSkills,
  EffortDirection,
  EffortLevel,
  HarnessId,
  MissionTaskAccess,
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

export const refuse = (text: string): AgentToolReply => ({ text, isError: true });

export interface AgentConsult {
  description: string;
  roster: readonly string[];
  ask(
    agent: string,
    message: string,
    signal: AbortSignal | undefined,
    callId: string,
  ): Promise<AgentToolReply>;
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

export interface AgentManager {
  list(): Promise<AgentToolReply>;
  create(
    settings: Pick<AgentSettings, "name" | "title"> & Partial<AgentSettings>,
  ): Promise<AgentToolReply>;
  update(agent: string, patch: Partial<AgentSettings>): Promise<AgentToolReply>;
  remove(agent: string): Promise<AgentToolReply>;
}

// SAFETY: starts a Mission on behalf of the run that holds it, which becomes the new Mission's parent; projectId undefined keeps the parent's Project and null starts it without one.
export interface AgentMissions {
  start(prompt: string, projectId: string | null | undefined): Promise<AgentToolReply>;
}

export interface AgentTaskRequest {
  readonly title: string;
  readonly brief: string;
  readonly assignee: string;
  readonly access: MissionTaskAccess;
}

// SAFETY: saves a task on behalf of the run that holds it and returns before the task runs; the task's result comes back to that run's thread as a new turn.
export interface AgentTasks {
  create(task: AgentTaskRequest): Promise<AgentToolReply>;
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
  instructions?: string;
  onSession?(sessionId: string): Promise<void>;
  onText?(text: string): Promise<void>;
  onThinking?(text: string): Promise<void>;
  onToolActivity?(activity: ToolActivity): Promise<void>;
  onUsage?(report: RunUsage | null, sessionId: string | null): Promise<void>;
  onApproval(request: AgentApprovalRequest): Promise<AgentApprovalDecision>;
  tools?: readonly string[];
  agents?: AgentConsult;
  interfaces?: AgentInterfaces;
  effortControl?: AgentEffortControl;
  messaging?: boolean;
  mcp?: McpScope;
  skills?: BotSkills;
  agentManager?: AgentManager;
  missions?: AgentMissions;
  tasks?: AgentTasks;
  // SAFETY: a thread's run keeps its engine session open for the thread's next run; any other run closes its session when it ends.
  keep?: SessionKeep;
}
