import type { ComponentType, MouseEvent } from "react";

import type {
  AnyPluginApi,
  EventName,
  MethodInput,
  MethodName,
  MethodOutput,
  PluginApi,
} from "./calls";

export type { Json, PluginApi } from "./calls";

export interface ComponentOverrideProps<Props extends object> {
  readonly Original: ComponentType<Props>;
  readonly props: Props;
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
  call<Name extends MethodName<Api>>(
    name: Name,
    ...input: MethodInput<Api, Name>
  ): Promise<MethodOutput<Api, Name>>;
  on<Name extends EventName<Api>>(name: Name, listener: (data: Api["events"][Name]) => void): void;
  onDispose(dispose: () => void): void;
}

export type PluginSetup<Api extends PluginApi = AnyPluginApi> = (
  chef: ChefApp<Api>,
) => void | Promise<void>;

export const definePlugin = <Api extends PluginApi = AnyPluginApi>(
  setup: PluginSetup<Api>,
): PluginSetup<Api> => setup;
