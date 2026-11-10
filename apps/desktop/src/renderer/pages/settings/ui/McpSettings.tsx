import { IconArrowUpRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpRight";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconPlugin1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlugin1";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import type { McpServer } from "@chef/domain";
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
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { Match } from "effect";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { CommandError } from "./CommandError";
import { McpServerDialog, useMcpDialogSession } from "./McpServerDialog";
import { SettingsPage, SettingsRow, settingsCard } from "./SettingsLayout";

type ServerAction = Exclude<McpServerCommand, { type: "list-mcp-servers" }>;

export function McpSettings() {
  const { view, connectionLost } = useDesktopState();

  if (view.status !== "ready") return null;

  return <McpServers servers={view.snapshot.mcpServers} offline={connectionLost} />;
}

function McpServers({ servers, offline }: { servers: ReadonlyArray<McpServer>; offline: boolean }) {
  const adding = useMcpDialogSession();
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

  return (
    <SettingsPage
      eyebrow="Capabilities"
      title="MCP servers"
      description="Give Pi tools from Model Context Protocol servers. Secrets stay on this computer."
      actions={
        <Button type="button" size="sm" disabled={offline} onClick={adding.show}>
          <IconPlusMedium data-icon="inline-start" aria-hidden="true" />
          Add server
        </Button>
      }
    >
      <McpServerDialog dialog={adding} />
      {offline && servers.length > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          Server status may be out of date until Chef reconnects.
        </p>
      )}
      {servers.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="stack">
              <IconPlugin1 />
            </EmptyMedia>
            <EmptyTitle>No MCP servers yet</EmptyTitle>
            <EmptyDescription>
              Add a server to let Pi use its tools, like a browser, a database or an issue tracker.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul aria-label="MCP servers" className={settingsCard}>
          {servers.map((server) => (
            <li key={server.name}>
              <ServerRow server={server} offline={offline} />
            </li>
          ))}
        </ul>
      )}
    </SettingsPage>
  );
}

function canSignIn(server: McpServer) {
  return (
    server.transport.type === "http" &&
    !server.transport.headers.some((header) => header.toLowerCase() === "authorization")
  );
}

function ServerRow({ server, offline }: { server: McpServer; offline: boolean }) {
  const editing = useMcpDialogSession();
  const [removing, setRemoving] = useState(false);
  const [pending, setPending] = useState<ServerAction["type"] | null>(null);
  const oauth = canSignIn(server);
  const busy = offline || pending !== null;
  const status = server.status.type;
  const summary =
    server.transport.type === "stdio"
      ? [server.transport.command, ...server.transport.args].join(" ")
      : server.transport.url;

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
    <SettingsRow
      title={
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="break-all">{server.name}</span>
          <Badge variant="outline">{server.transport.type === "stdio" ? "stdio" : "HTTP"}</Badge>
        </span>
      }
      description={
        <>
          <span className="block truncate">{server.description || summary}</span>
          <ServerStatus
            server={server}
            actions={{
              disabled: busy,
              oauth,
              signIn,
              check,
              cancel: () => run({ type: "cancel-mcp-server-sign-in", name: server.name }),
            }}
          />
        </>
      }
    >
      <div className="flex shrink-0 items-center gap-2">
        <Switch
          aria-label={`Enable ${server.name}`}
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
                aria-label={`More actions for ${server.name}`}
              />
            }
          >
            {pending === null ? (
              <IconDotGrid1x3Horizontal aria-hidden="true" />
            ) : (
              <Spinner aria-hidden />
            )}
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
            <DropdownMenuItem
              variant="destructive"
              disabled={busy}
              onClick={() => setRemoving(true)}
            >
              <IconTrashCan aria-hidden="true" />
              Remove…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <McpServerDialog dialog={editing} server={server} />
      <RemoveServerDialog
        key={removing ? "open" : "closed"}
        open={removing}
        onOpenChange={setRemoving}
        server={server}
      />
    </SettingsRow>
  );
}

function ServerStatus({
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
    <span className="mt-1 block">
      <span className="flex flex-wrap items-center gap-2">
        <span aria-live="polite" className={view.tone === "error" ? "text-destructive" : undefined}>
          {view.text}
        </span>
        {view.action}
      </span>
      {view.detail && <span className="mt-1 block break-words">{view.detail}</span>}
    </span>
  );
}

function RemoveServerDialog({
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
            <IconTrashCan />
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
