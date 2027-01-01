import type {
  AnyPluginApi,
  EventName,
  Json,
  MethodInput,
  MethodName,
  MethodOutput,
  PluginApi,
} from "./calls";
import type { Agent, Mission, Project } from "./data";

export type { Json, PluginApi } from "./calls";
export type {
  Agent,
  Mission,
  MissionRun,
  MissionStatus,
  MissionWorkspace,
  Project,
  Repository,
  RunResult,
} from "./data";

export type PluginAccess = "read" | "operate" | "git" | "terminal" | "admin";

export interface BranchOf {
  readonly repositoryId: string;
  readonly branch: string;
}

export interface MissionStart {
  readonly startedBy:
    | { readonly type: "user" }
    | { readonly type: "mission"; readonly missionId: string }
    | { readonly type: "agent-chat"; readonly botId: string };
  readonly projectId: string | null;
  readonly agentAccountId: string;
  readonly ownerBotId?: string | null | undefined;
  readonly model: string | null;
  readonly effort: string | null;
  readonly effortAuto?: boolean | undefined;
  readonly approvalMode: string;
  readonly mode: "worktree" | "checkout";
  readonly prompt: string;
  readonly context: {
    readonly mentions: ReadonlyArray<object>;
    readonly attachmentIds: ReadonlyArray<string>;
  };
  readonly baseBranches?: ReadonlyArray<BranchOf> | undefined;
  readonly existingBranches?: ReadonlyArray<BranchOf> | undefined;
}

export interface StartedMission {
  readonly id: string;
  readonly projectId: string | null;
  readonly name: string;
}

export interface MissionArchive {
  readonly missionId: string;
}

export interface MessageSend {
  readonly to:
    | { readonly type: "mission"; readonly missionId: string }
    | { readonly type: "agent"; readonly agentId: string };
  readonly sentBy:
    | { readonly type: "user" }
    | { readonly type: "agent"; readonly agentId: string; readonly missionId: string | null };
  readonly text: string;
}

export interface ChangesCommit {
  readonly missionId: string;
  readonly repositoryId: string;
  readonly message: string;
  readonly amend: boolean;
  readonly push: boolean;
}

export interface MissionPullRequest {
  readonly from: "mission";
  readonly missionId: string;
  readonly repositoryId: string;
  readonly title: string;
  readonly body: string;
}

export interface BranchPullRequest {
  readonly from: "branch";
  readonly repository: {
    readonly provider: string;
    readonly hostname: string;
    readonly repository: string;
  };
  readonly base: string;
  readonly head: string;
  readonly title: string;
  readonly body: string;
  readonly draft: boolean;
  readonly reviewers: ReadonlyArray<string>;
  readonly assignees: ReadonlyArray<string>;
  readonly labels: ReadonlyArray<string>;
  readonly milestone: string | null;
}

export type PullRequestOpen = MissionPullRequest | BranchPullRequest;

export interface OpenedPullRequest {
  readonly number: number;
  readonly url: string | null;
}

export interface ChefOperations {
  readonly "mission.start": { readonly input: MissionStart; readonly result: StartedMission };
  readonly "mission.archive": { readonly input: MissionArchive; readonly result: void };
  readonly "message.send": { readonly input: MessageSend; readonly result: void };
  readonly "changes.commit": {
    readonly input: ChangesCommit;
    readonly result: { readonly commit: string };
  };
  readonly "pull-request.open": {
    readonly input: PullRequestOpen;
    readonly result: OpenedPullRequest;
  };
}

export type OperationName = keyof ChefOperations;

export interface PluginStorage {
  get<Value>(key: string): Promise<Value | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<ReadonlyArray<string>>;
}

export interface PluginSecrets {
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}

export interface AgentTool<Input = unknown> {
  readonly name: string;
  readonly label?: string | undefined;
  readonly description: string;
  readonly parameters: { readonly [key: string]: Json };
  run(input: Input, context: { readonly signal: AbortSignal }): unknown;
}

export interface ChefDaemon<Api extends PluginApi = AnyPluginApi> {
  readonly pluginId: string;
  readonly signal: AbortSignal;
  readonly storage: PluginStorage;
  readonly secrets: PluginSecrets;
  missions(): Promise<ReadonlyArray<Mission>>;
  projects(): Promise<ReadonlyArray<Project>>;
  agents(): Promise<ReadonlyArray<Agent>>;
  operation<Name extends OperationName>(
    name: Name,
    override: (
      next: (input: ChefOperations[Name]["input"]) => Promise<ChefOperations[Name]["result"]>,
      input: ChefOperations[Name]["input"],
    ) => unknown,
  ): void;
  function<Args extends ReadonlyArray<unknown>, Result>(
    address: string,
    override: (next: (...args: Args) => Result, ...args: Args) => Result,
  ): void;
  method<Name extends MethodName<Api>>(
    name: Name,
    run: (
      ...input: MethodInput<Api, Name>
    ) => MethodOutput<Api, Name> | Promise<MethodOutput<Api, Name>>,
    options?: { readonly access?: PluginAccess },
  ): void;
  tool<Input = { readonly [key: string]: Json }>(tool: AgentTool<Input>): void;
  skills(folder: string | URL): void;
  emit<Name extends EventName<Api>>(name: Name, data: Api["events"][Name]): void;
  background(run: (signal: AbortSignal) => unknown, options?: { readonly everyMs?: number }): void;
  onDispose(dispose: () => unknown): void;
}

export type DaemonPluginSetup<Api extends PluginApi = AnyPluginApi> = (
  chef: ChefDaemon<Api>,
) => void | Promise<void>;

export const definePlugin = <Api extends PluginApi = AnyPluginApi>(
  setup: DaemonPluginSetup<Api>,
): DaemonPluginSetup<Api> => setup;
