import type { InstalledPlugin } from "@chef/domain";
import type { ChefApp, Json, PluginServer } from "@usechef/plugin-sdk/app";

import { desktop, localServerId, type PluginEvent, serverOf } from "../api";
import { idHere, idThere, isServerId } from "../api/servers";

type Listener = {
  readonly event: string;
  readonly hears: (serverId: string) => boolean;
  readonly run: (data: Json) => void;
};

export function currentServerId(hash = window.location.hash): string {
  const [, missionId] = /^#\/missions\/([^/?#]+)/.exec(hash) ?? [];

  return missionId === undefined ? localServerId : serverOf(decodeURIComponent(missionId));
}

export class PluginServers {
  private readonly listeners = new Set<Listener>();

  constructor(
    private readonly plugin: Pick<InstalledPlugin, "id" | "version">,
    private readonly onFailure: (part: string, cause: unknown) => void,
  ) {}

  receive({ serverId, event, data }: PluginEvent): void {
    for (const listener of this.listeners)
      if (listener.event === event && listener.hears(serverId))
        try {
          listener.run(JSON.parse(data));
        } catch (cause) {
          this.onFailure(event, cause);
        }
  }

  readonly api: Pick<ChefApp, "call" | "on" | "server"> = {
    call: (name, input) => this.call(currentServerId(), name, input),
    on: (event, run) => this.listen({ event, run, hears: (id) => id === currentServerId() }),
    server: (id): PluginServer => {
      const serverId = isServerId(id) ? id : serverOf(id);

      return {
        call: (name, input) => this.call(serverId, name, input),
        on: (event, run) => this.listen({ event, run, hears: (id) => id === serverId }),
        idThere,
        idHere: (id) => idHere(serverId, id),
      };
    },
  };

  private async call(serverId: string, method: string, input: unknown) {
    const { id, version } = this.plugin;

    return JSON.parse(
      await desktop.callPlugin(serverId, {
        id,
        method,
        version,
        input: JSON.stringify(input ?? null),
      }),
    );
  }

  private listen(listener: Listener): () => void {
    this.listeners.add(listener);

    return () => void this.listeners.delete(listener);
  }
}
