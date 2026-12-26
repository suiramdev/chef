import { plural } from "@chef/client-runtime/plural";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { IconCopyLink } from "@pixilui/icons/react/copy-link";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconLaptop } from "@pixilui/icons/react/laptop";
import { IconMore } from "@pixilui/icons/react/more";
import { IconPower } from "@pixilui/icons/react/power";
import { IconServer } from "@pixilui/icons/react/server";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import {
  desktop,
  localServerId,
  type ServerInfo,
  serverStatusLabels,
  userMessage,
} from "../../../shared/api";
import { serverDetail, serverFix, serverTone } from "../model/servers";
import { ConfirmDialog } from "./ConfirmDialog";
import { ConnectionStatus, rowIcon } from "./device-parts";
import { NameEditor } from "./NameEditor";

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
  const local = server.id === localServerId;
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [working, setWorking] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const afterMenu = useRef<"rename" | "remove" | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const statusId = useId();
  const fix = serverFix(server);

  useEffect(() => {
    if (editing || !restoreFocus.current) return;
    restoreFocus.current = false;
    menuButton.current?.focus();
  }, [editing]);

  const stopEditing = () => {
    afterMenu.current = null;
    setEditing(false);
    restoreFocus.current = true;
  };

  const work = (change: Promise<void>) => {
    setWorking(true);
    void change.catch(reportFailure).finally(() => setWorking(false));
  };

  const { address } = server;

  return (
    <li
      className={`flex flex-wrap items-center gap-3 px-4 py-3 ${editing ? "bg-muted/30" : "min-h-14"}`}
      aria-label={name}
      data-testid="server-row"
    >
      <span aria-hidden="true" className={rowIcon}>
        {local ? <IconLaptop /> : <IconServer />}
      </span>
      {editing ? (
        <NameEditor
          name={server.name}
          hint="Shown in this app only."
          inputRef={nameInput}
          rename={async (next) => {
            await desktop.renameServer(server.id, next);
          }}
          onClose={stopEditing}
        />
      ) : (
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
            <span className="min-w-0 break-words">{name}</span>
            {local && (
              <Badge variant="secondary" size="sm">
                This computer
              </Badge>
            )}
          </div>
          <ConnectionStatus
            id={statusId}
            tone={serverTone(server)}
            parts={[
              serverStatusLabels[server.status],
              ...serverDetail(server),
              server.status === "connected" && missions !== null
                ? plural(missions, "mission")
                : null,
            ]}
          />
        </div>
      )}
      {!editing && fix === "retry" && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={working}
          aria-label={`Try again to connect to ${name}`}
          onClick={() => work(desktop.retryServer(server.id))}
        >
          Try again
        </Button>
      )}
      {!editing && fix === "pair" && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Pair ${name} again`}
          onClick={onPairAgain}
        >
          Pair again
        </Button>
      )}
      {!editing && fix === "update" && (
        <Button variant="outline" size="sm" render={<Link to="/settings/general" />}>
          Update Chef
        </Button>
      )}
      {!editing && fix === "turn-on" && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={working}
          aria-label={`Turn on ${name}`}
          aria-describedby={statusId}
          onClick={() => work(desktop.setServerEnabled(server.id, true))}
        >
          Turn on
        </Button>
      )}
      {!local && (
        <DropdownMenu
          onOpenChangeComplete={(open) => {
            if (open || afterMenu.current !== "remove") return;
            afterMenu.current = null;
            setRemoving(true);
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
                  aria-label={`Actions for ${name}`}
                />
              }
            >
              <IconMore aria-hidden="true" />
            </DropdownMenuTrigger>
          </span>
          <DropdownMenuContent
            align="end"
            className="w-48"
            finalFocus={() =>
              afterMenu.current === "rename" ? nameInput.current : !afterMenu.current
            }
          >
            <DropdownMenuItem
              onClick={() => {
                afterMenu.current = "rename";
                setEditing(true);
              }}
            >
              <IconEdit aria-hidden="true" />
              Rename
            </DropdownMenuItem>
            {address && (
              <DropdownMenuItem
                onClick={() =>
                  void navigator.clipboard.writeText(address).then(
                    () => toast.success("Address copied"),
                    () => toast.error("Couldn’t copy to the clipboard"),
                  )
                }
              >
                <IconCopyLink aria-hidden="true" />
                Copy address
              </DropdownMenuItem>
            )}
            {server.enabled && (
              <DropdownMenuItem onClick={() => work(desktop.setServerEnabled(server.id, false))}>
                <IconPower aria-hidden="true" />
                Turn off
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={() => {
                afterMenu.current = "remove";
              }}
            >
              <IconDelete aria-hidden="true" />
              Remove server…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {!local && (
        <ConfirmDialog
          open={removing}
          onOpenChange={setRemoving}
          title={`Remove ${name}?`}
          description="Its missions leave your sidebar but keep running there. To add it again, you need a new link."
          action="Remove server"
          destructive
          confirm={async () => {
            await desktop.removeServer(server.id);
          }}
        />
      )}
    </li>
  );
}
