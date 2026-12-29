import { daemonPartProblem, type InstalledPlugin } from "@chef/domain";

import { localServerId, useDesktopState } from "../api";
import { PluginServerNoticeView } from "./PluginServerNoticeView";
import { useServerPlugins } from "./use-server-plugins";

export function PluginServerNotice({ plugin }: { plugin: InstalledPlugin }) {
  const { server } = useDesktopState();
  const serverId = server?.id ?? localServerId;
  const { found, refresh } = useServerPlugins(plugin.daemon ? [serverId] : []);
  const result = found.get(serverId);

  if (!result) return null;

  const problem =
    result.status === "error"
      ? result.message
      : daemonPartProblem(
          result.plugins.find(({ id }) => id === plugin.id),
          { allOff: result.allOff, version: server ? plugin.version : null },
        );

  if (problem === null) return null;

  return (
    <PluginServerNoticeView
      pluginName={plugin.name}
      serverName={server?.name ?? "this computer"}
      problem={problem}
      onCheck={refresh}
    />
  );
}
