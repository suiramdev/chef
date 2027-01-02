import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconMore } from "@pixilui/icons/react/more";
import { IconShield } from "@pixilui/icons/react/shield";
import { useEffect, useRef, useState } from "react";

import { type DeviceKind, removeDescription } from "../model/devices";
import { ConfirmDialog } from "./ConfirmDialog";
import { ConnectionStatus, DeviceIcon, rowIcon } from "./device-parts";
import { NameEditor } from "./NameEditor";

export function DeviceRowView({
  name,
  kind,
  online,
  status,
  access,
  here,
  rename,
  remove,
  onChangeAccess,
}: {
  name: string;
  kind: DeviceKind;
  online: boolean;
  status: string;
  access: string;
  here: string;
  rename(name: string): Promise<void>;
  remove(): Promise<void>;
  onChangeAccess(): void;
}) {
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const afterMenu = useRef<"rename" | "access" | "remove" | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing || !restoreFocus.current) return;
    restoreFocus.current = false;
    menuButton.current?.focus();
  }, [editing]);

  return (
    <li
      className={`flex items-center gap-3 px-4 py-3 ${editing ? "bg-muted/30" : "min-h-14"}`}
      data-testid="device-row"
    >
      <span aria-hidden="true" className={rowIcon}>
        <DeviceIcon kind={kind} />
      </span>
      {editing ? (
        <NameEditor
          name={name}
          hint={`Shown on ${here} only.`}
          inputRef={nameInput}
          rename={rename}
          onClose={() => {
            afterMenu.current = null;
            setEditing(false);
            restoreFocus.current = true;
          }}
        />
      ) : (
        <div className="min-w-0 flex-1">
          <div className="text-body weight-semibold break-words">{name}</div>
          <ConnectionStatus tone={online ? "online" : "offline"} parts={[status, access]} />
        </div>
      )}
      <DropdownMenu
        onOpenChangeComplete={(open) => {
          if (open || afterMenu.current === "rename") return;
          const chosen = afterMenu.current;

          afterMenu.current = null;

          if (chosen === "remove") setRemoving(true);
          if (chosen === "access") onChangeAccess();
        }}
      >
        <span className={editing ? "hidden" : "contents"}>
          <WithTooltip label={`Actions for ${name}`}>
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
          </WithTooltip>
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
          <DropdownMenuItem
            onClick={() => {
              afterMenu.current = "access";
            }}
          >
            <IconShield aria-hidden="true" />
            Change access…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              afterMenu.current = "remove";
            }}
          >
            <IconDelete aria-hidden="true" />
            Remove device…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove ${name}?`}
        description={removeDescription(here)}
        action="Remove device"
        destructive
        confirm={remove}
      />
    </li>
  );
}
