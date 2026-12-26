import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconMore } from "@pixilui/icons/react/more";
import { IconShield } from "@pixilui/icons/react/shield";
import { useEffect, useRef, useState } from "react";

import { accessSummary, type Device, deviceStatus, removeDescription } from "../model/devices";
import { ConfirmDialog } from "./ConfirmDialog";
import { ConnectionStatus, DeviceIcon, rowIcon } from "./device-parts";
import { NameEditor } from "./NameEditor";

export function DeviceRow({
  device,
  now,
  here,
  rename,
  remove,
  onChangeAccess,
}: {
  device: Device;
  now: number;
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
  const status = deviceStatus(device, now);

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
        <DeviceIcon device={device} />
      </span>
      {editing ? (
        <NameEditor
          name={device.name}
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
          <div className="text-sm font-medium break-words">{device.name}</div>
          <ConnectionStatus
            tone={status.online ? "online" : "offline"}
            parts={[status.text, accessSummary(device.scopes)]}
          />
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
          <DropdownMenuTrigger
            render={
              <Button
                ref={menuButton}
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Actions for ${device.name}`}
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
        title={`Remove ${device.name}?`}
        description={removeDescription(here)}
        action="Remove device"
        destructive
        confirm={remove}
      />
    </li>
  );
}
