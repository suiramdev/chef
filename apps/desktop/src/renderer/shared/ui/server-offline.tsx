import { useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../api";
import { ServerOfflineView } from "./server-offline-view";

export function ServerOffline({ description }: { description: string }) {
  const { server } = useDesktopState();
  const [retrying, setRetrying] = useState(false);

  if (!server || server.status === "connected") return null;
  const refused = server.status === "refused" || server.status === "incompatible";

  return (
    <ServerOfflineView
      name={server.name}
      state={server.status === "connecting" ? "connecting" : refused ? "refused" : "offline"}
      description={server.detail ?? description}
      retrying={retrying}
      onRetry={() => {
        setRetrying(true);
        void desktop
          .retryServer(server.id)
          .catch((cause: unknown) => toast.error(userMessage(cause)))
          .finally(() => setRetrying(false));
      }}
    />
  );
}
