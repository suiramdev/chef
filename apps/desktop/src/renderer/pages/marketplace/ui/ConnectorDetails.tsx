import { address, connectorServer } from "@chef/client-runtime/marketplace-connectors";
import type { MarketplaceConnector, McpServer } from "@chef/domain";

import { useDesktopState } from "../../../shared/api";
import { connectorLogo } from "../config/icons";
import { acceptConnectorUpdate, entryKey } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import {
  AddressChange,
  ConnectorDetailsView,
  ConnectorUpdateNotice,
  EditedConnector,
  HostChange,
  RetiredConnector,
  SignInChange,
} from "./ConnectorDetailsView";
import { ConnectorAction } from "./ConnectorEntry";
import { ConnectorRow, useConnectorChecks } from "./ConnectorsSection";
import { MissingEntry } from "./MissingEntry";

export function MarketplaceConnectorDetails({ slug }: { slug: string }) {
  const { view } = useDesktopState();
  const servers = view.status === "ready" ? view.snapshot.mcpServers : none;

  return (
    <MissingEntry section="connectors">
      {(catalog) => {
        const connector = catalog.connectors.find((item) => item.slug === slug);

        if (connector) return <Details key={slug} connector={connector} />;

        const retired = catalog.retiredConnectors?.find((item) => item.slug === slug);

        return (
          retired &&
          connectorServer(retired, servers) && <Details key={slug} connector={retired} retired />
        );
      }}
    </MissingEntry>
  );
}

const none = [] as const;

function ConnectorNotice({
  connector,
  server,
  retired,
  offline,
}: {
  connector: MarketplaceConnector;
  server: McpServer;
  retired: boolean;
  offline: boolean;
}) {
  const pending = useMarketplaceStore((state) =>
    state.running.has(entryKey("connector", connector.slug)),
  );

  const link = server.connector;

  if (retired) return <RetiredConnector />;

  if (link?.edited) return <EditedConnector />;

  if (!link?.update) return null;

  const { update } = link;
  const from = new URL(address(server)).host;
  const to = new URL(update.url).host;

  return (
    <ConnectorUpdateNotice
      name={connector.name}
      disabled={offline || pending}
      onAccept={() => void acceptConnectorUpdate(connector, server.name, update)}
    >
      {from === to ? (
        update.url !== address(server) && <AddressChange url={update.url} />
      ) : (
        <HostChange from={from} to={to} url={update.url} />
      )}
      {update.signIn !== link.signIn && <SignInChange signIn={update.signIn} />}
    </ConnectorUpdateNotice>
  );
}

function Details({
  connector,
  retired = false,
}: {
  connector: MarketplaceConnector;
  retired?: boolean;
}) {
  const { view, connectionLost } = useDesktopState();
  const servers = view.status === "ready" ? view.snapshot.mcpServers : none;
  const server = connectorServer(connector, servers);

  useConnectorChecks(servers, connectionLost);

  return (
    <ConnectorDetailsView
      logo={connectorLogo(connector)}
      name={connector.name}
      summary={connector.summary}
      description={connector.description}
      author={connector.author}
      account={server?.connector?.signIn ?? connector.signIn}
      address={server ? address(server) : connector.url}
      setup={server?.status.type === "connected" ? undefined : connector.setup}
      signIn={connector.signIn}
      actions={<ConnectorAction connector={connector} server={server} offline={connectionLost} />}
      notice={
        server && (
          <ConnectorNotice
            connector={connector}
            server={server}
            retired={retired}
            offline={connectionLost}
          />
        )
      }
      connection={
        server && <ConnectorRow server={server} connector={undefined} offline={connectionLost} />
      }
    />
  );
}
