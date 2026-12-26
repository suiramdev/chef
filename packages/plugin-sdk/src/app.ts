import type { Mission } from "@chef/domain";
import type { Command, Reply, Snapshot } from "@chef/protocol";
import type { ComponentType, MouseEvent } from "react";

import type {
  AnyPluginApi,
  EventName,
  Json,
  MethodInput,
  MethodName,
  MethodOutput,
  PluginApi,
} from "./calls";

export type { Json, PluginApi } from "./calls";
export type { Mission, ThreadEvent } from "@chef/domain";
export type { Command, Reply, Snapshot } from "@chef/protocol";

export interface ComponentOverrideProps<Props extends object> {
  readonly Original: ComponentType<Props>;
  readonly props: Props;
}

export type PluginIcon = ComponentType<{ className?: string }>;

export interface PluginPage {
  readonly id: string;
  readonly title: string;
  readonly icon?: PluginIcon;
  readonly address?: string;
  readonly sidebar?: boolean | "more";
  readonly component: ComponentType<{ readonly path: string }>;
}

export interface PluginMissionTab {
  readonly id: string;
  readonly title: string;
  readonly component: ComponentType<{ readonly mission: Mission }>;
}

export interface ToolCall {
  readonly id: string;
  readonly tool: string;
  readonly status: "running" | "waiting" | "completed" | "failed" | "stopped";
  readonly input: Json;
  readonly output: string | null;
}

export interface PluginToolCard {
  readonly tool: string;
  readonly component: ComponentType<{
    readonly call: ToolCall;
    readonly missionId: string | null;
  }>;
}

export interface ComposerDraft {
  readonly text: string;
  setText(text: string): void;
}

export interface ButtonPlaces {
  readonly composer: {
    readonly draft: ComposerDraft;
    readonly projectId: string | null;
    readonly missionId: string | null;
    readonly agentId: string | null;
  };
  readonly "mission-header": { readonly mission: Mission };
}

export type ButtonPlace = keyof ButtonPlaces;

export interface PluginButton<Context> {
  readonly id: string;
  readonly label: string;
  readonly icon: PluginIcon;
  onPress(context: Context): void | Promise<void>;
}

export type ChefDestination =
  | { readonly type: "mission"; readonly missionId: string }
  | { readonly type: "new-mission" }
  | { readonly type: "page"; readonly id: string; readonly path?: string };

export interface PluginServer<Api extends PluginApi = AnyPluginApi> {
  call<Name extends MethodName<Api>>(
    name: Name,
    ...input: MethodInput<Api, Name>
  ): Promise<MethodOutput<Api, Name>>;
  on<Name extends EventName<Api>>(
    name: Name,
    listener: (data: Api["events"][Name]) => void,
  ): () => void;
  idThere(id: string): string;
  idHere(id: string): string;
}

export interface ChefApp<Api extends PluginApi = AnyPluginApi> {
  readonly pluginId: string;
  readonly signal: AbortSignal;
  component<Props extends object>(
    address: string,
    override: ComponentType<ComponentOverrideProps<Props>>,
  ): void;
  element<Props extends object>(address: string, change: (props: Props) => Partial<Props>): void;
  press(
    address: string,
    handler: (next: () => void, event: MouseEvent<HTMLElement>) => void | Promise<void>,
  ): void;
  function<Args extends ReadonlyArray<unknown>, Result>(
    address: string,
    override: (next: (...args: Args) => Result, ...args: Args) => Result,
  ): void;
  page(page: PluginPage): void;
  missionTab(tab: PluginMissionTab): void;
  toolCard(card: PluginToolCard): void;
  button<Place extends ButtonPlace>(place: Place, button: PluginButton<ButtonPlaces[Place]>): void;
  styles(css: string): void;
  globalStyles(css: string): void;
  useSnapshot(): Snapshot | null;
  useSnapshots(): ReadonlyArray<Snapshot>;
  request(command: Command): Promise<Exclude<Reply, { type: "error" }>>;
  open(destination: ChefDestination): void;
  href(destination: ChefDestination): string;
  readonly AgentAvatar: ComponentType<{ readonly agentId: string | null; className?: string }>;
  server(id: string): PluginServer<Api>;
  readonly call: PluginServer<Api>["call"];
  readonly on: PluginServer<Api>["on"];
  onDispose(dispose: () => void): void;
}

export type PluginSetup<Api extends PluginApi = AnyPluginApi> = (
  chef: ChefApp<Api>,
) => void | Promise<void>;

export const definePlugin = <Api extends PluginApi = AnyPluginApi>(
  setup: PluginSetup<Api>,
): PluginSetup<Api> => setup;
