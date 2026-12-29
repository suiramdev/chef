export type Json =
  | string
  | number
  | boolean
  | null
  | undefined
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };

type Method = (...input: never) => unknown;

export interface PluginApi {
  readonly methods: { readonly [name: string]: Method };
  readonly events: object;
}

export type AnyPluginApi = {
  readonly methods: { readonly [name: string]: (input?: unknown) => unknown };
  readonly events: { readonly [name: string]: Json };
};

export type MethodName<Api extends PluginApi> = keyof Api["methods"] & string;

export type EventName<Api extends PluginApi> = keyof Api["events"] & string;

export type MethodInput<Api extends PluginApi, Name extends MethodName<Api>> = Parameters<
  Api["methods"][Name]
>;

export type MethodOutput<Api extends PluginApi, Name extends MethodName<Api>> = Awaited<
  ReturnType<Api["methods"][Name]>
>;
