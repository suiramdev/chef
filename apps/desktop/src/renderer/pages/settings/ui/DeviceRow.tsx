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
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconMore } from "@pixilui/icons/react/more";
import { IconShieldOff } from "@pixilui/icons/react/shield-off";
import { useEffect, useId, useRef, useState } from "react";

import { CommandError } from "../../../shared/ui/command-error";
import { type Device, deviceDetails, deviceStatus, revokeDescription } from "../model/devices";
import { DeviceIcon, ScopeChips, StatusDot } from "./device-parts";

const iconTile =
  "grid size-8 shrink-0 place-items-center rounded-md border bg-muted/40 text-muted-foreground [&_svg]:size-4";

export function DeviceRow({
  device,
  now,
  here,
  machineName,
  rename,
  revoke,
}: {
  device: Device;
  now: number;
  here: string;
  machineName: string;
  rename(name: string): Promise<void>;
  revoke(): Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(device.name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const afterMenu = useRef<"rename" | "revoke" | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const status = deviceStatus(device, now);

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

    if (value === device.name) {
      stopEditing();

      return;
    }

    setPending(true);
    setError(null);

    try {
      await rename(value);
      stopEditing();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request failed. Try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <li
      className={`flex items-center gap-3 px-4 py-3 ${editing ? "bg-muted/30" : "min-h-14"}`}
      data-testid="device-row"
    >
      <span aria-hidden="true" className={iconTile}>
        <DeviceIcon device={device} />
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
              aria-label={`Name for ${device.name}`}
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
            Shown on {here} only. Enter saves, Esc cancels.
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
            <span className="break-words">{device.name}</span>
            <ScopeChips scopes={device.scopes} />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            <StatusDot tone={status.online ? "online" : "offline"} />
            {deviceDetails(device, now).map((part, index) => (
              <span key={part} className="inline-flex items-center gap-1.5">
                {index > 0 && <span aria-hidden="true">·</span>}
                {part}
              </span>
            ))}
          </div>
        </div>
      )}
      <DropdownMenu
        onOpenChangeComplete={(open) => {
          if (open || afterMenu.current !== "revoke") return;
          afterMenu.current = null;
          setRevoking(true);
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
              setName(device.name);
              setError(null);
              setEditing(true);
            }}
          >
            <IconEdit aria-hidden="true" />
            Rename
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              afterMenu.current = "revoke";
            }}
          >
            <IconShieldOff aria-hidden="true" />
            Revoke access…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RevokeDeviceDialog
        key={revoking ? "open" : "closed"}
        open={revoking}
        onOpenChange={setRevoking}
        device={device}
        machineName={machineName}
        revoke={revoke}
      />
    </li>
  );
}

function RevokeDeviceDialog({
  open,
  onOpenChange,
  device,
  machineName,
  revoke,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  device: Device;
  machineName: string;
  revoke(): Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setPending(true);
    setError(null);

    try {
      await revoke();
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request failed. Try again.");
      setPending(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-125">
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconShieldOff className="text-destructive" />
          </AlertDialogMedia>
          <AlertDialogTitle>Revoke {device.name}?</AlertDialogTitle>
          <AlertDialogDescription>{revokeDescription(device, machineName)}</AlertDialogDescription>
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
            Revoke {device.name}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
