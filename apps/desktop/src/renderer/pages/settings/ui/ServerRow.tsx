import { plural } from "@chef/client-runtime/plural";
import { useState } from "react";
import { toast } from "sonner";

import {
  desktop,
  localServerId,
  type ServerInfo,
  serverStatusLabels,
  userMessage,
} from "../../../shared/api";
import { writeClipboard } from "../../../shared/lib/clipboard";
import { serverDetail, serverFix, serverTone } from "../model/servers";
import { ServerRowView } from "./ServerRowView";

function reportFailure(cause: unknown) {
  toast.error(userMessage(cause));
}

export function ServerRow({
  server,
  name,
  missions,
  onPairAgain,
}: {
  server: ServerInfo;
  name: string;
  missions: number | null;
  onPairAgain(): void;
}) {
  const [working, setWorking] = useState(false);
  const { address } = server;

  const work = (change: Promise<void>) => {
    setWorking(true);
    void change.catch(reportFailure).finally(() => setWorking(false));
  };

  return (
    <ServerRowView
      name={name}
      editableName={server.name}
      local={server.id === localServerId}
      tone={serverTone(server)}
      details={[
        serverStatusLabels[server.status],
        ...serverDetail(server),
        server.status === "connected" && missions !== null ? plural(missions, "mission") : null,
      ]}
      fix={serverFix(server)}
      enabled={server.enabled}
      hasAddress={Boolean(address)}
      working={working}
      rename={async (next) => {
        await desktop.renameServer(server.id, next);
      }}
      remove={async () => {
        await desktop.removeServer(server.id);
      }}
      onRetry={() => work(desktop.retryServer(server.id))}
      onPairAgain={onPairAgain}
      onEnabledChange={(enabled) => work(desktop.setServerEnabled(server.id, enabled))}
      onCopyAddress={() => {
        if (address)
          void writeClipboard(address).then(
            () => toast.success("Address copied"),
            () => toast.error("Couldn’t copy to the clipboard"),
          );
      }}
    />
  );
}
