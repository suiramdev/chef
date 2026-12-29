import type { ReactNode } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../shared/api";
import { ServerScope } from "../shared/ui/server-scope";
import { MissionConnectingView, MissionUnavailableView } from "./RemoteMissionPageView";
import { useServerOf } from "./ServerScope";

export function RemoteMissionPage({
  missionId,
  children,
}: {
  missionId: string;
  children: ReactNode;
}) {
  const server = useServerOf(missionId);

  if (server === null) return children;

  if (server === undefined)
    return (
      <MissionUnavailableView
        title="Mission not found"
        description="This Mission's server isn't in Chef anymore. Add the server again in Settings to reach its Missions."
      />
    );

  const { info } = server;

  if (info.status === "off")
    return (
      <MissionUnavailableView
        title={`${info.name} is off`}
        description="Turn the server on in Settings to open its Missions."
      />
    );

  if (info.status === "incompatible" || info.status === "refused")
    return (
      <MissionUnavailableView
        title={`Chef can't open Missions on ${info.name}`}
        description={info.detail ?? "Check the server in Settings."}
      />
    );

  if (server.snapshot === null)
    return info.status === "connecting" ? (
      <MissionConnectingView server={info.name} />
    ) : (
      <MissionUnavailableView
        title={`${info.name} is offline`}
        description={info.detail ?? "Chef can't reach this server."}
        onRetry={() =>
          void desktop
            .retryServer(info.id)
            .catch((cause: unknown) => toast.error(userMessage(cause)))
        }
      />
    );

  return <ServerScope server={server}>{children}</ServerScope>;
}
