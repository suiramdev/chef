import type { ReactNode } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../shared/api";
import { ServerScope } from "../shared/ui/server-scope";
import { PageConnectingView, PageUnavailableView } from "./RemotePageView";
import { useServerOf } from "./ServerScope";

export function RemotePage({
  id,
  noun,
  children,
}: {
  id: string;
  noun: "Mission" | "Agent";
  children: ReactNode;
}) {
  const server = useServerOf(id);

  if (server === null) return children;

  if (server === undefined)
    return (
      <PageUnavailableView
        title={`${noun} not found`}
        description={`This ${noun}'s server isn't in Chef anymore. Add the server again in Settings to reach its ${noun}s.`}
      />
    );

  const { info } = server;

  if (info.status === "off")
    return (
      <PageUnavailableView
        title={`${info.name} is off`}
        description={`Turn the server on in Settings to open its ${noun}s.`}
      />
    );

  if (info.status === "incompatible" || info.status === "refused")
    return (
      <PageUnavailableView
        title={`Chef can't open ${noun}s on ${info.name}`}
        description={info.detail ?? "Check the server in Settings."}
      />
    );

  if (server.snapshot === null)
    return info.status === "connecting" ? (
      <PageConnectingView server={info.name} />
    ) : (
      <PageUnavailableView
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
