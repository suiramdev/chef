import { awaitsConsent } from "@chef/client-runtime/marketplace-connectors";
import type { MarketplaceConnector, McpServer } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconCheck } from "@pixilui/icons/react/check";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { connect, entryKey, reconnect } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { ConnectorIcon, EntryRow } from "./MarketplaceLayout";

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
    <EntryRow
      media={<ConnectorIcon connector={connector} />}
      name={connector.name}
      description={failed ? "Couldn’t connect" : connector.summary}
      link={(children, className) => (
        <Link
          to="/marketplace/connectors/$slug"
          params={{ slug: connector.slug }}
          className={className}
        >
          {children}
        </Link>
      )}
    >
      {awaitsConsent(server) ? (
        <Button
          variant="secondary"
          size="sm"
          nativeButton={false}
          aria-label={`Review the ${connector.name} update`}
          render={<Link to="/marketplace/connectors/$slug" params={{ slug: connector.slug }} />}
        >
          Review update
        </Button>
      ) : (
        <ConnectorAction connector={connector} server={server} offline={offline} />
      )}
    </EntryRow>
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

  if (server && !server.enabled)
    return <span className="px-1.5 text-xs text-muted-foreground">Off</span>;

  if (status?.type === "connected")
    return (
      <span className="flex h-7 items-center gap-1 px-1.5 text-xs text-muted-foreground">
        <IconCheck aria-hidden="true" className="size-4 text-gain" />
        Connected
      </span>
    );

  if (url !== null)
    return (
      <Button
        variant="outline"
        size="sm"
        nativeButton={false}
        aria-label={`Open the ${connector.name} sign-in page`}
        render={<a href={url} target="_blank" rel="noreferrer" />}
      >
        Finish sign-in
        <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
      </Button>
    );

  if (
    pending ||
    status?.type === "checking" ||
    status?.type === "signing-in" ||
    status?.type === "unchecked"
  )
    return (
      <Button type="button" variant="outline" size="sm" disabled aria-busy>
        <Spinner data-icon="inline-start" aria-hidden />
        Connecting…
      </Button>
    );

  if (server && status?.type === "sign-in-required")
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={offline}
        aria-label={`Sign in to ${connector.name}`}
        onClick={() => {
          setSigningIn(true);
          void reconnect(connector, server.name, "sign-in-mcp-server");
        }}
      >
        Sign in
      </Button>
    );

  if (server)
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={offline}
        aria-label={`Try ${connector.name} again`}
        onClick={() => void reconnect(connector, server.name, "check-mcp-server")}
      >
        Try again
      </Button>
    );

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={offline}
      aria-label={`Connect ${connector.name}`}
      onClick={() => {
        setSigningIn(connector.signIn);
        void connect(connector);
      }}
    >
      <IconAdd data-icon="inline-start" aria-hidden="true" />
      Connect
    </Button>
  );
}
