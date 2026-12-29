import {
  address,
  awaitsConsent,
  connectorServer,
  serverConnector,
} from "@chef/client-runtime/marketplace-connectors";
import { matches } from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceConnector, McpServer } from "@chef/domain";
import type { McpServerCommand } from "@chef/protocol";
import { Match } from "effect";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { connectorLogo } from "../config/icons";
import type { SectionSearch } from "../lib/search";
import { setConnectorUpdates } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";
import { ConnectorDialog, useConnectorDialogSession } from "./ConnectorDialog";
import { ConnectorEntry } from "./ConnectorEntry";
import {
  AddConnectorButton,
  AutomaticUpdatesView,
  ConnectorCategory,
  ConnectorMenuView,
  ConnectorRowView,
  ConnectorsOutOfDate,
  ConnectorStatusButton,
  ConnectorStatusView,
  NoConnectors,
  OpenSignInPage,
  RemoveConnectorDialogView,
} from "./ConnectorsSectionView";
import { EntrySection } from "./MarketplaceLayout";
import { MarketplacePage, NothingFound } from "./MarketplacePage";

type ServerAction = Exclude<McpServerCommand, { type: "list-mcp-servers" }>;

export function useConnectorChecks(servers: ReadonlyArray<McpServer>, offline: boolean) {
  const requested = useRef(new Set<string>());

  useEffect(() => {
    if (offline) return;

    for (const server of servers) {
      if (
        !server.enabled ||
        server.status.type !== "unchecked" ||
        requested.current.has(server.name)
      )
        continue;

      requested.current.add(server.name);

      desktop
        .mcpServer({ type: "check-mcp-server", name: server.name })
        .catch((cause: unknown) => toast.error(userMessage(cause)));
    }
  }, [servers, offline]);
}

const none: ReadonlyArray<McpServer> = [];

export function MarketplaceConnectors({ search }: { search: SectionSearch }) {
  const { view, connectionLost } = useDesktopState();
  const adding = useConnectorDialogSession();
  const servers = view.status === "ready" ? view.snapshot.mcpServers : none;

  useConnectorChecks(servers, connectionLost);

  if (view.status !== "ready") return null;

  return (
    <>
      <MarketplacePage
        section="connectors"
        search={search}
        installedCount={servers.length}
        add={<AddConnectorButton disabled={connectionLost} onAdd={adding.show} />}
        browse={({ categories, connectors }) =>
          categories
            .map((category) => ({
              ...category,
              connectors: connectors.filter((item) => item.category === category.slug),
            }))
            .filter((category) => category.connectors.length > 0)
            .map((category) => (
              <ConnectorCategory
                key={category.slug}
                label={category.label}
                count={category.connectors.length}
              >
                {category.connectors.map((connector) => (
                  <ConnectorEntry
                    key={connector.slug}
                    connector={connector}
                    server={connectorServer(connector, servers)}
                    offline={connectionLost}
                  />
                ))}
              </ConnectorCategory>
            ))
        }
        installed={(query) => (
          <>
            <Connectors servers={servers} offline={connectionLost} query={query} />
            {query === "" && view.snapshot.connectorUpdates && (
              <AutomaticUpdates
                automatic={view.snapshot.connectorUpdates.automatic}
                offline={connectionLost}
              />
            )}
          </>
        )}
      />
      <ConnectorDialog dialog={adding} />
    </>
  );
}

function AutomaticUpdates({ automatic, offline }: { automatic: boolean; offline: boolean }) {
  const pending = useMarketplaceStore((state) => state.running.has("connectors:updates"));

  return (
    <AutomaticUpdatesView
      automatic={automatic}
      disabled={offline || pending}
      onChange={(next) => void setConnectorUpdates(next)}
    />
  );
}

function Connectors({
  servers,
  offline,
  query,
}: {
  servers: ReadonlyArray<McpServer>;
  offline: boolean;
  query: string;
}) {
  const catalog = ready(useMarketplaceStore((state) => state.catalog));
  const rows = servers
    .map((server) => ({ server, connector: serverConnector(server, catalog) }))
    .filter(
      ({ server, connector }) =>
        query === "" ||
        matches(query, server.name, connector?.name ?? "", server.description, address(server)),
    );

  if (servers.length === 0) return <NoConnectors />;

  if (rows.length === 0)
    return <NothingFound query={query} hint="Try another word, or add a custom connector." />;

  const groups = [
    { title: "From the Marketplace", rows: rows.filter((row) => row.connector) },
    { title: "Added by you", rows: rows.filter((row) => !row.connector) },
  ].filter((group) => group.rows.length > 0);

  return (
    <>
      {offline && <ConnectorsOutOfDate />}
      {groups.map((group) => (
        <EntrySection key={group.title} title={group.title} count={group.rows.length} layout="list">
          {group.rows.map(({ server, connector }) => (
            <ConnectorRow
              key={server.name}
              server={server}
              connector={connector}
              offline={offline}
            />
          ))}
        </EntrySection>
      ))}
    </>
  );
}

function canSignIn(server: McpServer) {
  return (
    server.transport.type === "http" &&
    !server.transport.headers.some((header) => header.toLowerCase() === "authorization")
  );
}

export function ConnectorRow({
  server,
  connector,
  offline,
}: {
  server: McpServer;
  connector: MarketplaceConnector | undefined;
  offline: boolean;
}) {
  const editing = useConnectorDialogSession();
  const [removing, setRemoving] = useState(false);
  const [pending, setPending] = useState<ServerAction["type"] | null>(null);
  const oauth = canSignIn(server);
  const busy = offline || pending !== null;
  const status = server.status.type;
  const label = connector?.name ?? server.name;

  function run(action: ServerAction) {
    setPending(action.type);
    desktop.mcpServer(action).then(
      () => setPending(null),
      (cause: unknown) => {
        setPending(null);
        toast.error(userMessage(cause));
      },
    );
  }

  const signIn = () => run({ type: "sign-in-mcp-server", name: server.name });
  const check = () => run({ type: "check-mcp-server", name: server.name });

  return (
    <ConnectorRowView
      slug={connector?.slug}
      logo={connectorLogo(connector)}
      name={label}
      transport={server.transport.type}
      review={awaitsConsent(server)}
      description={server.description || address(server)}
      status={
        <ConnectorStatus
          server={server}
          actions={{
            disabled: busy,
            oauth,
            signIn,
            check,
            cancel: () => run({ type: "cancel-mcp-server-sign-in", name: server.name }),
          }}
        />
      }
      enabled={server.enabled}
      busy={busy}
      onToggle={(enabled) => run({ type: "set-mcp-server-enabled", name: server.name, enabled })}
    >
      <ConnectorMenuView
        name={label}
        offline={offline}
        pending={pending !== null}
        busy={busy}
        checkable={server.enabled && status !== "checking" && status !== "signing-in"}
        canSignIn={status !== "signing-in"}
        onEdit={editing.show}
        onCheck={check}
        onSignIn={oauth ? signIn : undefined}
        onSignOut={
          server.signedIn
            ? () => run({ type: "sign-out-mcp-server", name: server.name })
            : undefined
        }
        onRemove={() => setRemoving(true)}
      />
      <ConnectorDialog dialog={editing} server={server} />
      <RemoveConnectorDialog
        key={removing ? "open" : "closed"}
        open={removing}
        onOpenChange={setRemoving}
        server={server}
      />
    </ConnectorRowView>
  );
}

function ConnectorStatus({
  server,
  actions,
}: {
  server: McpServer;
  actions: {
    disabled: boolean;
    oauth: boolean;
    signIn(): void;
    check(): void;
    cancel(): void;
  };
}) {
  if (!server.enabled) return <ConnectorStatusView text="Off" />;

  return Match.value(server.status).pipe(
    Match.discriminatorsExhaustive("type")({
      unchecked: () => <ConnectorStatusView text="Not checked" />,
      checking: () => <ConnectorStatusView text="Checking…" />,
      connected: ({ tools }) => (
        <ConnectorStatusView
          text={tools.length === 1 ? "Connected · 1 tool" : `Connected · ${tools.length} tools`}
        />
      ),
      "sign-in-required": () =>
        actions.oauth ? (
          <ConnectorStatusView text="Sign-in needed">
            <ConnectorStatusButton disabled={actions.disabled} onClick={actions.signIn}>
              Sign in
            </ConnectorStatusButton>
          </ConnectorStatusView>
        ) : (
          <ConnectorStatusView
            text="Sign-in needed"
            detail="The server didn't accept the Authorization header. Edit it to update the value."
          />
        ),
      "signing-in": ({ url }) => (
        <ConnectorStatusView text="Waiting for sign-in">
          <>
            {url !== null && <OpenSignInPage url={url} />}
            <ConnectorStatusButton quiet disabled={actions.disabled} onClick={actions.cancel}>
              Cancel
            </ConnectorStatusButton>
          </>
        </ConnectorStatusView>
      ),
      failed: ({ message }) => (
        <ConnectorStatusView text="Couldn’t connect" failed detail={message}>
          <ConnectorStatusButton disabled={actions.disabled} onClick={actions.check}>
            Check again
          </ConnectorStatusButton>
        </ConnectorStatusView>
      ),
    }),
  );
}

function RemoveConnectorDialog({
  open,
  onOpenChange,
  server,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  server: McpServer;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  function remove() {
    setPending(true);
    setError(undefined);
    desktop.mcpServer({ type: "remove-mcp-server", name: server.name }).then(
      () => {
        onOpenChange(false);
        toast.success(`${server.name} removed`);
      },
      (cause: unknown) => {
        setError(userMessage(cause));
        setPending(false);
      },
    );
  }

  return (
    <RemoveConnectorDialogView
      name={server.name}
      pending={pending}
      error={error}
      open={open}
      onOpenChange={onOpenChange}
      onRemove={remove}
    />
  );
}
