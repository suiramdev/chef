import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconImac } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconImac";
import { IconPencil } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencil";
import { IconServer } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconServer";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import { IconUserGroup } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconUserGroup";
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
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import {
  desktop,
  localServerId,
  type ServerInfo,
  team,
  type TeamMembership,
  userMessage,
} from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { serverFailed, serverStatusLabels, serverTone, versionLabel } from "../model/servers";
import { useTeamLink } from "../model/team";
import { StatusDot, Tag } from "./device-parts";

const iconTile =
  "grid size-8 shrink-0 place-items-center rounded-md border bg-muted/40 text-muted-foreground [&_svg]:size-4";

export function ServerRow({
  server,
  joined,
}: {
  server: ServerInfo;
  joined: TeamMembership | null;
}) {
  const local = server.id === localServerId;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(server.name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const { link, setLink } = useTeamLink(server);
  const menuButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const afterMenu = useRef<"rename" | "remove" | "unlink" | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const detailId = useId();
  const version = versionLabel(server);

  useEffect(() => {
    if (editing || !restoreFocus.current) return;
    restoreFocus.current = false;
    menuButton.current?.focus();
  }, [editing]);

  const stopEditing = () => {
    afterMenu.current = null;
    setEditing(false);
    setError(null);
    restoreFocus.current = true;
  };

  const save = async () => {
    const value = name.trim();

    if (!value || value.length > 64) {
      setError("Enter a name between 1 and 64 characters.");

      return;
    }

    if (value === server.name) {
      stopEditing();

      return;
    }

    setPending(true);
    setError(null);

    try {
      await desktop.renameServer(server.id, value);
      stopEditing();
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      setPending(false);
    }
  };

  const linkable = joined !== null && server.status === "connected" && !link;
  const linkServer = () =>
    void team.link(server.id).then(
      (next) => {
        setLink(next);
        toast.success(`${server.name} linked to ${next?.name ?? "your team"}`);
      },
      (cause: unknown) => toast.error(userMessage(cause)),
    );

  const retry = () => {
    setRetrying(true);
    void desktop
      .retryServer(server.id)
      .catch((cause: unknown) => toast.error(userMessage(cause)))
      .finally(() => setRetrying(false));
  };

  return (
    <li
      className={`flex flex-wrap items-center gap-3 px-4 py-3 ${editing ? "bg-muted/30" : "min-h-14"}`}
      aria-label={server.name}
      data-testid="server-row"
    >
      <span aria-hidden="true" className={iconTile}>
        {local ? <IconImac /> : <IconServer />}
      </span>
      {editing ? (
        <form
          className="min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Input
              ref={nameInput}
              autoFocus
              aria-label={`Name for ${server.name}`}
              aria-describedby={hintId}
              aria-invalid={error !== null}
              autoComplete="off"
              maxLength={64}
              className="w-70"
              value={name}
              disabled={pending}
              onChange={(event) => setName(event.target.value)}
              onFocus={(event) => event.target.select()}
              onKeyDown={(event) => {
                if (event.key === "Escape" && !pending) {
                  event.preventDefault();
                  stopEditing();
                }
              }}
            />
            <Button type="submit" disabled={pending}>
              {pending && <Spinner data-icon="inline-start" aria-hidden />}Save
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={stopEditing}>
              Cancel
            </Button>
          </div>
          <p id={hintId} className="mt-1.5 text-xs text-muted-foreground">
            Shown in this app only. Enter saves, Esc cancels.
          </p>
          {error && (
            <p role="alert" className="mt-1.5 text-xs text-destructive">
              {error}
            </p>
          )}
        </form>
      ) : (
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
            <span className="break-words">{server.name}</span>
            {server.outdated && server.status === "connected" && (
              <Tag tone="warning">Older than this app</Tag>
            )}
            {link && (
              <Tag tone="muted" icon={<IconUserGroup aria-hidden="true" />}>
                Linked to {link.name}
              </Tag>
            )}
          </div>
          <div
            id={detailId}
            className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground"
          >
            <StatusDot tone={serverTone(server)} />
            {[serverStatusLabels[server.status], server.address, version]
              .filter((part): part is string => Boolean(part))
              .map((part, index) => (
                <span key={part} className="inline-flex min-w-0 items-center gap-1.5 break-all">
                  {index > 0 && <span aria-hidden="true">·</span>}
                  {part}
                </span>
              ))}
          </div>
          {serverFailed(server) && server.detail && (
            <p className="mt-1 text-xs text-muted-foreground">{server.detail}</p>
          )}
        </div>
      )}
      {!editing && serverFailed(server) && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={retrying}
          aria-label={`Try again to connect to ${server.name}`}
          onClick={retry}
        >
          Try again
        </Button>
      )}
      {!local && !editing && (
        <Switch
          aria-label={`Connect to ${server.name}`}
          aria-describedby={detailId}
          checked={server.enabled}
          onCheckedChange={(enabled: boolean) =>
            void desktop
              .setServerEnabled(server.id, enabled)
              .catch((cause: unknown) => toast.error(userMessage(cause)))
          }
        />
      )}
      {(!local || linkable || link) && (
        <DropdownMenu
          onOpenChangeComplete={(open) => {
            const action = afterMenu.current;

            if (open || action === null || action === "rename") return;
            afterMenu.current = null;

            if (action === "remove") setRemoving(true);
            else setUnlinking(true);
          }}
        >
          <span className={editing ? "hidden" : "contents"}>
            <DropdownMenuTrigger
              render={
                <Button
                  ref={menuButton}
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Actions for ${server.name}`}
                />
              }
            >
              <IconDotGrid1x3Horizontal aria-hidden="true" />
            </DropdownMenuTrigger>
          </span>
          <DropdownMenuContent
            align="end"
            className="w-64"
            finalFocus={() =>
              afterMenu.current === "rename" ? nameInput.current : !afterMenu.current
            }
          >
            {linkable && (
              <DropdownMenuItem disabled={!server.linksTeams} onClick={linkServer}>
                <IconUserGroup aria-hidden="true" />
                {server.linksTeams
                  ? `Link to ${joined.session.team.name}`
                  : "Update this server to link it to a team"}
              </DropdownMenuItem>
            )}
            {link && (
              <DropdownMenuItem
                onClick={() => {
                  afterMenu.current = "unlink";
                }}
              >
                <IconUserGroup aria-hidden="true" />
                Unlink from {link.name}…
              </DropdownMenuItem>
            )}
            {!local && (
              <>
                <DropdownMenuItem
                  onClick={() => {
                    afterMenu.current = "rename";
                    setName(server.name);
                    setError(null);
                    setEditing(true);
                  }}
                >
                  <IconPencil aria-hidden="true" />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => {
                    afterMenu.current = "remove";
                  }}
                >
                  <IconTrashCan aria-hidden="true" />
                  Remove…
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {!local && (
        <RemoveServerDialog
          key={removing ? "open" : "closed"}
          open={removing}
          onOpenChange={setRemoving}
          server={server}
        />
      )}
      {link && (
        <UnlinkServerDialog
          key={unlinking ? "linked" : "unlinked"}
          open={unlinking}
          onOpenChange={setUnlinking}
          server={server}
          teamName={link.name}
          onUnlinked={() => {
            setUnlinking(false);
            setLink(null);
          }}
        />
      )}
    </li>
  );
}

function RemoveServerDialog({
  open,
  onOpenChange,
  server,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  server: ServerInfo;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setPending(true);
    setError(null);

    try {
      await desktop.removeServer(server.id);
      onOpenChange(false);
    } catch (cause) {
      setError(userMessage(cause));
      setPending(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-125">
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconTrashCan className="text-destructive" />
          </AlertDialogMedia>
          <AlertDialogTitle>Remove {server.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Chef forgets this server and its token on this computer, and its Missions leave the
            sidebar. Nothing stops on the server: its Missions keep running there, and you can add
            it again with a new code.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <CommandError message={error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => void confirm()}
          >
            {pending && <Spinner data-icon="inline-start" aria-hidden />}
            Remove {server.name}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function UnlinkServerDialog({
  open,
  onOpenChange,
  server,
  teamName,
  onUnlinked,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  server: ServerInfo;
  teamName: string;
  onUnlinked(): void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setPending(true);
    setError(null);

    try {
      await team.unlink(server.id);
      onUnlinked();
    } catch (cause) {
      setError(userMessage(cause));
      setPending(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-125">
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconUserGroup />
          </AlertDialogMedia>
          <AlertDialogTitle>
            Unlink {server.name} from {teamName}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            The team’s members are disconnected from this server at once and can’t reach it anymore.
            Its Missions and your own devices aren’t affected.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <CommandError message={error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button type="button" disabled={pending} onClick={() => void confirm()}>
            {pending && <Spinner data-icon="inline-start" aria-hidden />}
            Unlink
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
