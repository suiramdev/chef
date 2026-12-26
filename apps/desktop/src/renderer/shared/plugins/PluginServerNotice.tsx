import { daemonPartProblem, type InstalledPlugin } from "@chef/domain";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { IconWarning } from "@pixilui/icons/react/warning";

import { localServerId, useDesktopState } from "../api";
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
    <div className="shrink-0 p-3">
      <Alert role="status">
        <IconWarning aria-hidden="true" />
        <AlertTitle>
          {plugin.name} isn’t available on {server?.name ?? "this computer"}
        </AlertTitle>
        <AlertDescription>
          <p>{problem} What needs that server won’t work until this is fixed.</p>
          <Button type="button" variant="outline" size="sm" onClick={refresh}>
            Check again
          </Button>
        </AlertDescription>
      </Alert>
    </div>
  );
}
