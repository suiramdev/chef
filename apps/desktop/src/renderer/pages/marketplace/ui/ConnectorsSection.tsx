import {
  address,
  awaitsConsent,
  connectorServer,
  serverConnector,
} from "@chef/client-runtime/marketplace-connectors";
import { matches } from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceConnector, McpServer } from "@chef/domain";
import type { McpServerCommand } from "@chef/protocol";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@chef/ui/components/field";
import { Separator } from "@chef/ui/components/separator";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconConnector } from "@pixilui/icons/react/connector";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconMore } from "@pixilui/icons/react/more";
import { Link } from "@tanstack/react-router";
import { Match } from "effect";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import type { SectionSearch } from "../lib/search";
import { setConnectorUpdates } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";
import { ConnectorDialog, useConnectorDialogSession } from "./ConnectorDialog";
import { ConnectorEntry } from "./ConnectorEntry";
import { ConnectorIcon, EntryRow, EntrySection } from "./MarketplaceLayout";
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
        add={
          <Button type="button" disabled={connectionLost} onClick={adding.show}>
            <IconAdd data-icon="inline-start" aria-hidden="true" />
            Add custom
          </Button>
        }
        browse={({ categories, connectors }) =>
          categories
            .map((category) => ({
              ...category,
              connectors: connectors.filter((item) => item.category === category.slug),
            }))
            .filter((category) => category.connectors.length > 0)
            .map((category) => (
              <div key={category.slug} className="space-y-6">
                <Separator />
                <EntrySection title={category.label} count={category.connectors.length}>
                  {category.connectors.map((connector) => (
                    <ConnectorEntry
                      key={connector.slug}
                      connector={connector}
                      server={connectorServer(connector, servers)}
                      offline={connectionLost}
                    />
                  ))}
                </EntrySection>
              </div>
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
  const id = useId();
  const pending = useMarketplaceStore((state) => state.running.has("connectors:updates"));

  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={id}>Update connectors automatically</FieldLabel>
        <FieldDescription id={`${id}-description`}>
          Chef checks for fixes every few hours. It asks you before a connector moves to another
          host or changes how you sign in, and never changes one you edited or added yourself.
        </FieldDescription>
      </FieldContent>
      <Switch
        id={id}
        aria-describedby={`${id}-description`}
        checked={automatic}
        disabled={offline || pending}
        onCheckedChange={(next) => void setConnectorUpdates(next)}
      />
    </Field>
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

  if (servers.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="stack">
            <IconConnector />
          </EmptyMedia>
          <EmptyTitle>No connectors yet</EmptyTitle>
          <EmptyDescription>
            Connect one from Browse, or add your own MCP server with Add custom.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );

  if (rows.length === 0)
    return <NothingFound query={query} hint="Try another word, or add a custom connector." />;

  const groups = [
    { title: "From the Marketplace", rows: rows.filter((row) => row.connector) },
    { title: "Added by you", rows: rows.filter((row) => !row.connector) },
  ].filter((group) => group.rows.length > 0);

  return (
    <>
      {offline && (
        <p role="status" className="text-sm text-muted-foreground">
          Connector status may be out of date until Chef reconnects.
        </p>
      )}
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
    <EntryRow
      layout="list"
      media={<ConnectorIcon connector={connector} />}
      name={connector?.name ?? server.name}
      badges={
        <>
          <Badge variant="outline">{server.transport.type === "stdio" ? "stdio" : "HTTP"}</Badge>
          {awaitsConsent(server) && <Badge variant="secondary">Update to review</Badge>}
        </>
      }
      description={server.description || address(server)}
      link={
        connector &&
        ((children, className) => (
          <Link
            to="/marketplace/connectors/$slug"
            params={{ slug: connector.slug }}
            className={className}
          >
            {children}
          </Link>
        ))
      }
      details={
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
    >
      <Switch
        aria-label={`Enable ${label}`}
        checked={server.enabled}
        disabled={busy}
        onCheckedChange={(enabled) =>
          run({ type: "set-mcp-server-enabled", name: server.name, enabled })
        }
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={offline}
              aria-label={`More actions for ${label}`}
            />
          }
        >
          {pending === null ? <IconMore aria-hidden="true" /> : <Spinner aria-hidden />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem disabled={busy} onClick={editing.show}>
            Edit…
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy || !server.enabled || status === "checking" || status === "signing-in"}
            onClick={check}
          >
            Check connection
          </DropdownMenuItem>
          {server.signedIn ? (
            <DropdownMenuItem
              disabled={busy}
              onClick={() => run({ type: "sign-out-mcp-server", name: server.name })}
            >
              Sign out
            </DropdownMenuItem>
          ) : (
            oauth && (
              <DropdownMenuItem disabled={busy || status === "signing-in"} onClick={signIn}>
                Sign in
              </DropdownMenuItem>
            )
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" disabled={busy} onClick={() => setRemoving(true)}>
            <IconDelete aria-hidden="true" />
            Remove…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConnectorDialog dialog={editing} server={server} />
      <RemoveConnectorDialog
        key={removing ? "open" : "closed"}
        open={removing}
        onOpenChange={setRemoving}
        server={server}
      />
    </EntryRow>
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
  const view: { text: string; tone?: "error"; detail?: string; action?: ReactNode } = server.enabled
    ? Match.value(server.status).pipe(
        Match.discriminatorsExhaustive("type")({
          unchecked: () => ({ text: "Not checked" }),
          checking: () => ({ text: "Checking…" }),
          connected: ({ tools }) => ({
            text: tools.length === 1 ? "Connected · 1 tool" : `Connected · ${tools.length} tools`,
          }),
          "sign-in-required": () =>
            actions.oauth
              ? {
                  text: "Sign-in needed",
                  action: (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={actions.disabled}
                      onClick={actions.signIn}
                    >
                      Sign in
                    </Button>
                  ),
                }
              : {
                  text: "Sign-in needed",
                  detail:
                    "The server didn't accept the Authorization header. Edit it to update the value.",
                },
          "signing-in": ({ url }) => ({
            text: "Waiting for sign-in",
            action: (
              <>
                {url !== null && (
                  <Button
                    variant="outline"
                    size="xs"
                    nativeButton={false}
                    render={<a href={url} target="_blank" rel="noreferrer" />}
                  >
                    Open sign-in page
                    <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={actions.disabled}
                  onClick={actions.cancel}
                >
                  Cancel
                </Button>
              </>
            ),
          }),
          failed: ({ message }) => ({
            text: "Couldn’t connect",
            tone: "error" as const,
            detail: message,
            action: (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={actions.disabled}
                onClick={actions.check}
              >
                Check again
              </Button>
            ),
          }),
        }),
      )
    : { text: "Off" };

  return (
    <>
      <span className="flex flex-wrap items-center gap-2">
        <span aria-live="polite" className={view.tone === "error" ? "text-destructive" : undefined}>
          {view.text}
        </span>
        {view.action}
      </span>
      {view.detail && <span className="mt-1 block break-words">{view.detail}</span>}
    </>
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
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconDelete />
          </AlertDialogMedia>
          <AlertDialogTitle>Remove “{server.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            Pi can no longer use its tools. Its saved values and sign-in are deleted.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <CommandError message={error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={pending} onClick={remove}>
            {pending && <Spinner data-icon="inline-start" aria-hidden />}
            Remove
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
