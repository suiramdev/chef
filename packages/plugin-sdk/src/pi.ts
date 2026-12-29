import type { AnyPluginApi, MethodInput, MethodName, MethodOutput, PluginApi } from "./calls";

export type { Json, PluginApi } from "./calls";

export interface DaemonConnection<Api extends PluginApi = AnyPluginApi> {
  readonly inChef: boolean;
  call<Name extends MethodName<Api>>(
    name: Name,
    ...input: MethodInput<Api, Name>
  ): Promise<MethodOutput<Api, Name>>;
}

export interface PiHost {
  call(pluginId: string, method: string, input: string): Promise<string>;
}

export const piHostKey = Symbol.for("chef.plugin-sdk.pi");

const piHost = (): PiHost | undefined => Reflect.get(globalThis, piHostKey);

export const connectToChef = <Api extends PluginApi = AnyPluginApi>(
  pluginId: string,
): DaemonConnection<Api> => ({
  get inChef() {
    return piHost() !== undefined;
  },
  call: async (name, ...input) => {
    const host = piHost();

    if (!host)
      throw new Error(
        `This needs the plug-in "${pluginId}" in Chef, and this is Pi without Chef. Don't try again: tell the user it only works in Chef.`,
      );

    return JSON.parse(await host.call(pluginId, name, JSON.stringify(input[0] ?? null)));
  },
});
