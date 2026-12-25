import { address, connectorServer } from "@chef/client-runtime/marketplace-connectors";
import type { MarketplaceConnector, McpServer } from "@chef/domain";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconInfo } from "@pixilui/icons/react/info";
import { Link } from "@tanstack/react-router";

import { useDesktopState } from "../../../shared/api";
import { acceptConnectorUpdate, entryKey } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { ConnectorAction } from "./ConnectorEntry";
import { ConnectorRow, useConnectorChecks } from "./ConnectorsSection";
import {
  BackLabel,
  ConnectorIcon,
  DetailPage,
  DetailSection,
  EntrySection,
  UpdateNotice,
} from "./MarketplaceLayout";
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

  if (retired)
    return (
      <Alert role="note">
        <IconInfo aria-hidden="true" />
        <AlertTitle>No longer in the Marketplace</AlertTitle>
        <AlertDescription>
          Your connection keeps working, but Chef doesn’t update it anymore. If you remove it, you
          can’t connect it from here again.
        </AlertDescription>
      </Alert>
    );

  if (link?.edited)
    return (
      <Alert role="note">
        <IconInfo aria-hidden="true" />
        <AlertTitle>You edited this connector</AlertTitle>
        <AlertDescription>
          Chef doesn’t update it. To get updates again, remove it, then connect it from here.
        </AlertDescription>
      </Alert>
    );

  if (!link?.update) return null;

  const { update } = link;
  const from = new URL(address(server)).host;
  const to = new URL(update.url).host;

  return (
    <UpdateNotice
      title={`Review the ${connector.name} update`}
      action={
        <Button
          type="button"
          size="sm"
          disabled={offline || pending}
          onClick={() => void acceptConnectorUpdate(connector, server.name, update)}
        >
          Accept update
        </Button>
      }
    >
      {from === to ? (
        update.url !== address(server) && <p>Its address changes to {update.url}.</p>
      ) : (
        <p>
          It moves from {from} to {to}. Agents will send your data to {update.url}. Your saved
          sign-in is deleted, not sent there.
        </p>
      )}
      {update.signIn !== link.signIn && (
        <p>
          {update.signIn
            ? "It now asks you to sign in with your browser."
            : "It no longer asks you to sign in."}
        </p>
      )}
      <p>Nothing changes until you accept.</p>
    </UpdateNotice>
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
    <DetailPage
      back={
        <Link to="/marketplace/connectors">
          <BackLabel>Connectors</BackLabel>
        </Link>
      }
      media={<ConnectorIcon connector={connector} large />}
      name={connector.name}
      summary={connector.summary}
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
      facts={[
        ["Made by", connector.author],
        [
          "Account",
          (server?.connector?.signIn ?? connector.signIn)
            ? "Sign in with your browser"
            : "Not needed",
        ],
        ["MCP server", server ? address(server) : connector.url],
      ]}
    >
      <DetailSection title="What it does">
        <p className="text-sm">{connector.description}</p>
      </DetailSection>
      {connector.setup && server?.status.type !== "connected" && (
        <Alert role="note">
          <IconInfo aria-hidden="true" />
          <AlertTitle>Before you connect</AlertTitle>
          <AlertDescription>{connector.setup}</AlertDescription>
        </Alert>
      )}
      {server && (
        <EntrySection title="Connection" layout="list">
          <ConnectorRow server={server} connector={undefined} offline={connectionLost} />
        </EntrySection>
      )}
      {connector.signIn && (
        <Alert role="note">
          <IconGuardrail aria-hidden="true" />
          <AlertTitle>Agents act with your account</AlertTitle>
          <AlertDescription>
            They can read and change what you can in {connector.name}. Each tool call follows your
            approval settings.
          </AlertDescription>
        </Alert>
      )}
    </DetailPage>
  );
}
