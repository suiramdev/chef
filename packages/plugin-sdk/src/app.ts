import type { Mission } from "@chef/domain";
import type { Command, Reply, Snapshot } from "@chef/protocol";
import type { ComponentType, MouseEvent } from "react";

export interface ComponentOverrideProps<Props extends object> {
  readonly Original: ComponentType<Props>;
  readonly props: Props;
}

export type PluginIcon = ComponentType<{ className?: string }>;

export interface PluginPage {
  readonly id: string;
  readonly title: string;
  readonly icon?: PluginIcon;
  readonly sidebar?: boolean;
  readonly component: ComponentType<{ readonly path: string }>;
}

export interface PluginMissionTab {
  readonly id: string;
  readonly title: string;
  readonly component: ComponentType<{ readonly mission: Mission }>;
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

export interface ChefApp {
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
  button<Place extends ButtonPlace>(place: Place, button: PluginButton<ButtonPlaces[Place]>): void;
  styles(css: string): void;
  globalStyles(css: string): void;
  useSnapshot(): Snapshot | null;
  useSnapshots(): ReadonlyArray<Snapshot>;
  request(command: Command): Promise<Exclude<Reply, { type: "error" }>>;
  open(destination: ChefDestination): void;
  readonly AgentAvatar: ComponentType<{ readonly agentId: string | null; className?: string }>;
  onDispose(dispose: () => void): void;
}

export type PluginSetup = (chef: ChefApp) => void | Promise<void>;

export const definePlugin = (setup: PluginSetup): PluginSetup => setup;
