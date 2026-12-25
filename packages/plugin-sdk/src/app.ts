import type { ComponentType, MouseEvent } from "react";

export interface ComponentOverrideProps<Props extends object> {
  readonly Original: ComponentType<Props>;
  readonly props: Props;
}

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
  onDispose(dispose: () => void): void;
}

export type PluginSetup = (chef: ChefApp) => void | Promise<void>;

export const definePlugin = (setup: PluginSetup): PluginSetup => setup;
