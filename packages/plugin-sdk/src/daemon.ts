import type {
  AnyPluginApi,
  EventName,
  MethodInput,
  MethodName,
  MethodOutput,
  PluginApi,
} from "./calls";

export type { Json, PluginApi } from "./calls";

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

export interface ChefOperations {
  readonly "mission.start": { readonly input: MissionStart; readonly result: StartedMission };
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

export interface ChefDaemon<Api extends PluginApi = AnyPluginApi> {
  readonly pluginId: string;
  readonly signal: AbortSignal;
  readonly storage: PluginStorage;
  readonly secrets: PluginSecrets;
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
