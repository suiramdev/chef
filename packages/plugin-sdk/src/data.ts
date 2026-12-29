export type MissionStatus = "idle" | "working" | "waiting";

export type RunResult = "completed" | "failed" | "stopped" | "interrupted";

export interface MissionRun {
  readonly result: RunResult;
  readonly endedAt: string;
}

export interface MissionWorkspace {
  readonly repositoryId: string;
  readonly branch: string | null;
  readonly path: string;
}

export interface Mission {
  readonly id: string;
  readonly serverId: string;
  readonly name: string;
  readonly projectId: string | null;
  readonly agentId: string | null;
  readonly status: MissionStatus;
  readonly preparing: boolean;
  readonly lastRun: MissionRun | null | undefined;
  readonly unread: boolean;
  readonly archived: boolean;
  readonly lastActivityAt: string;
  readonly workspaces: ReadonlyArray<MissionWorkspace>;
}

export interface Repository {
  readonly id: string;
  readonly name: string;
  readonly path: string;
}

export interface Project {
  readonly id: string;
  readonly serverId: string;
  readonly name: string;
  readonly archived: boolean;
  readonly repositories: ReadonlyArray<Repository>;
}

export interface Agent {
  readonly id: string;
  readonly serverId: string;
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly archived: boolean;
}

export interface Server {
  readonly id: string;
  readonly name: string;
  readonly connected: boolean;
}

export interface NewMission {
  readonly prompt: string;
  readonly projectId?: string | null | undefined;
  readonly agentId?: string | null | undefined;
  readonly serverId?: string | undefined;
}

export type MessageSender =
  | { readonly type: "user" }
  | { readonly type: "agent"; readonly agentId: string | null }
  | { readonly type: "chef" };

export interface Message {
  readonly id: string;
  readonly serverId: string;
  readonly sentBy: MessageSender;
  readonly text: string;
  readonly sentAt: string;
}
