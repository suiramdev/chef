import type { MarketplaceCatalog, MarketplaceConnector, McpServer } from "@chef/domain";

import { matches } from "./marketplace-entries";

const sameAddress = (left: string, right: string) =>
  left.replace(/\/$/, "") === right.replace(/\/$/, "");

const isLinked = (connector: MarketplaceConnector, server: McpServer) =>
  server.connector?.slug === connector.slug;

const hasAddressOf = (connector: MarketplaceConnector, { connector: link, transport }: McpServer) =>
  link === undefined && transport.type === "http" && sameAddress(transport.url, connector.url);

export const connectorServer = (
  connector: MarketplaceConnector,
  servers: ReadonlyArray<McpServer>,
) =>
  servers.find((server) => isLinked(connector, server)) ??
  servers.find((server) => hasAddressOf(connector, server));

export const serverConnector = (
  server: McpServer,
  catalog: Pick<MarketplaceCatalog, "connectors" | "retiredConnectors"> | undefined,
) =>
  server.connector
    ? [...(catalog?.connectors ?? []), ...(catalog?.retiredConnectors ?? [])].find((connector) =>
        isLinked(connector, server),
      )
    : catalog?.connectors.find((connector) => hasAddressOf(connector, server));

export const awaitsConsent = (server: McpServer | undefined) =>
  server?.connector != null && server.connector.update !== null;

export const connectorMatches = (query: string, connector: MarketplaceConnector) =>
  matches(query, connector.name, connector.summary, connector.description);

export const address = ({ transport }: McpServer) =>
  transport.type === "stdio" ? [transport.command, ...transport.args].join(" ") : transport.url;
