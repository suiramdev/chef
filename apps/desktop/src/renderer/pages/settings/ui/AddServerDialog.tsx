import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { IconServer } from "@pixilui/icons/react/server";
import { useId, useState } from "react";

import { desktop, type ServerInfo, userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { privateHttpHost } from "../model/server-address";
import { Mono } from "./device-parts";

const headerTile =
  "grid size-10 shrink-0 place-items-center rounded-lg border bg-muted/40 text-foreground [&_svg]:size-5";

function isLink(value: string): boolean {
  return value.trim().startsWith("chef://pair");
}

export function AddServerDialog({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  onAdded(server: ServerInfo): void;
}) {
  const id = useId();
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [netbirdHost, setNetbirdHost] = useState<string | null>(null);
  const linked = isLink(code);
  const confirmable = privateHttpHost(linked ? code : address);
  const confirmed = confirmable !== null && confirmable === netbirdHost;

  const reset = () => {
    setAddress("");
    setCode("");
    setName("");
    setNetbirdHost(null);
    setError(null);
  };

  const submit = async () => {
    if (!linked && address.trim() === "") {
      setError("Enter the server's address, or paste the link from chef-daemon pair.");

      return;
    }

    if (code.trim() === "") {
      setError("Enter the pairing code from chef-daemon pair.");

      return;
    }

    if (confirmable && !confirmed) {
      setError(`Confirm that ${confirmable} is the server's NetBird address, or use https.`);

      return;
    }

    setPending(true);
    setError(null);

    try {
      const added = await desktop.addServer({
        address: linked ? "" : address,
        code,
        name,
        netbirdHost: confirmed ? confirmable : undefined,
      });

      reset();
      onAdded(added);
      onOpenChange(false);
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <div className="flex items-start gap-3">
              <span aria-hidden="true" className={headerTile}>
                <IconServer />
              </span>
              <div className="min-w-0">
                <DialogTitle>Add server</DialogTitle>
                <DialogDescription>
                  On the server, run <Mono>chef-daemon pair</Mono>, then enter the address and the
                  code it prints, or paste its link.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-code`}>Pairing code or link</FieldLabel>
              <Input
                id={`${id}-code`}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                placeholder="7KQM-4XPD"
                value={code}
                disabled={pending}
                onChange={(event) => setCode(event.target.value)}
              />
            </Field>
            <Field data-disabled={linked || undefined}>
              <FieldLabel htmlFor={`${id}-address`}>Address</FieldLabel>
              <Input
                id={`${id}-address`}
                autoComplete="off"
                spellCheck={false}
                placeholder="https://chef.example.com"
                aria-describedby={`${id}-address-hint`}
                value={linked ? "" : address}
                disabled={pending || linked}
                onChange={(event) => setAddress(event.target.value)}
              />
              <FieldDescription id={`${id}-address-hint`}>
                {linked
                  ? "The link carries the address."
                  : "Use https, or http on this computer or a private network like Tailscale."}
              </FieldDescription>
            </Field>
            {confirmable && (
              <label htmlFor={`${id}-netbird`} className="flex items-start gap-3">
                <Checkbox
                  id={`${id}-netbird`}
                  className="mt-0.5"
                  checked={confirmed}
                  disabled={pending}
                  aria-describedby={`${id}-netbird-help`}
                  onCheckedChange={(checked) => {
                    setNetbirdHost(checked ? confirmable : null);
                    setError(null);
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="text-sm font-medium">This is the server's NetBird address</span>
                  <span
                    id={`${id}-netbird-help`}
                    className="mt-0.5 block text-xs text-muted-foreground"
                  >
                    Chef will use http with {confirmable}. Keep NetBird on when you use this server:
                    on another network, its token could be read.
                  </span>
                </span>
              </label>
            )}
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name (optional)</FieldLabel>
              <Input
                id={`${id}-name`}
                autoComplete="off"
                maxLength={64}
                placeholder="The address's host"
                value={name}
                disabled={pending}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
          </FieldGroup>
          {error && <CommandError message={error} />}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending && <Spinner data-icon="inline-start" aria-hidden />}
              {pending ? "Pairing…" : "Add server"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
