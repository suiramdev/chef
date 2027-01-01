import type { PluginApi } from "@usechef/plugin-sdk/daemon";

export interface Decision {
  readonly text: string;
  readonly reason: string;
  readonly at: string;
}

export interface DecisionsApi extends PluginApi {
  methods: {
    list: () => ReadonlyArray<Decision>;
  };
  events: { recorded: Decision };
}
