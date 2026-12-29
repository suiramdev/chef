import { awaitsConsent } from "@chef/client-runtime/marketplace-connectors";
import type { MarketplaceConnector, McpServer } from "@chef/domain";
import { useEffect, useState } from "react";

import { connectorLogo } from "../config/icons";
import { connect, entryKey, reconnect } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import {
  ConnectorActionView,
  ConnectorEntryView,
  ReviewConnectorUpdate,
} from "./ConnectorEntryView";

export function ConnectorEntry({
  connector,
  server,
  offline,
}: {
  connector: MarketplaceConnector;
  server: McpServer | undefined;
  offline: boolean;
}) {
  const failed = server?.enabled && server.status.type === "failed";

  return (
    <ConnectorEntryView
      slug={connector.slug}
      logo={connectorLogo(connector)}
      name={connector.name}
      description={failed ? "Couldn’t connect" : connector.summary}
    >
      {awaitsConsent(server) ? (
        <ReviewConnectorUpdate slug={connector.slug} name={connector.name} />
      ) : (
        <ConnectorAction connector={connector} server={server} offline={offline} />
      )}
    </ConnectorEntryView>
  );
}

export function ConnectorAction({
  connector,
  server,
  offline,
}: {
  connector: MarketplaceConnector;
  server: McpServer | undefined;
  offline: boolean;
}) {
  const [signingIn, setSigningIn] = useState(false);
  const pending = useMarketplaceStore((state) =>
    state.running.has(entryKey("connector", connector.slug)),
  );

  const status = server?.status;
  const url = status?.type === "signing-in" ? status.url : null;

  useEffect(() => {
    if (!signingIn || url === null) return;
    setSigningIn(false);
    window.open(url, "_blank", "noreferrer");
  }, [signingIn, url]);

  function actionState() {
    if (server && !server.enabled) return "off";

    if (status?.type === "connected") return "connected";

    if (url !== null) return "waiting-for-sign-in";

    if (
      pending ||
      status?.type === "checking" ||
      status?.type === "signing-in" ||
      status?.type === "unchecked"
    )
      return "connecting";

    if (status?.type === "sign-in-required") return "sign-in-required";

    return server ? "failed" : "not-connected";
  }

  return (
    <ConnectorActionView
      name={connector.name}
      state={actionState()}
      signInUrl={url ?? undefined}
      offline={offline}
      onSignIn={() => {
        if (!server) return;
        setSigningIn(true);
        void reconnect(connector, server.name, "sign-in-mcp-server");
      }}
      onRetry={() => {
        if (server) void reconnect(connector, server.name, "check-mcp-server");
      }}
      onConnect={() => {
        setSigningIn(connector.signIn);
        void connect(connector);
      }}
    />
  );
}
