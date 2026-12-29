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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { type ReactNode, useId } from "react";

import { CommandError } from "../../../shared/ui/command-error";
import { CommandLine, Summary, SummaryRow } from "./device-parts";

export function AddServerDialogView({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={false}>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function ServerCheckForm({
  known,
  knownName,
  machineName,
  computer,
  url,
  connection,
  here,
  access,
  name,
  pending,
  problem,
  onNameChange,
  onBack,
  onSubmit,
}: {
  known: boolean;
  knownName: string;
  machineName: string;
  computer: string;
  url: string;
  connection: string;
  here: string;
  access: string;
  name: string;
  pending: boolean;
  problem: string | null;
  onNameChange(name: string): void;
  onBack(): void;
  onSubmit(): void;
}) {
  const id = useId();

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{known ? `Pair ${knownName} again?` : `Add ${machineName}?`}</DialogTitle>
        <DialogDescription>
          It answered with these details. Add it only if you recognize them.
        </DialogDescription>
      </DialogHeader>
      <Summary>
        <SummaryRow label="Computer" value={computer} />
        <SummaryRow label="Address" value={url} mono />
        <SummaryRow label="Connection" value={connection} />
        <SummaryRow
          label={`${here === "this Mac" ? "This Mac" : "This computer"} gets`}
          value={access}
        />
      </Summary>
      <Field>
        <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
        <Input
          id={`${id}-name`}
          autoFocus
          autoComplete="off"
          maxLength={64}
          value={name}
          disabled={pending}
          onChange={(event) => onNameChange(event.target.value)}
        />
        <FieldDescription>Shown in this app only.</FieldDescription>
      </Field>
      {problem !== null && <CommandError message={problem} />}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onBack}>
          Back
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" aria-hidden />}
          {known ? "Pair again" : "Add server"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ServerLinkForm({
  pairAgain,
  code,
  address,
  typed,
  confirmable,
  confirmed,
  pending,
  retrying,
  codeProblem,
  addressProblem,
  problem,
  onCodeChange,
  onAddressChange,
  onConfirmedChange,
  onSetup,
  onSubmit,
}: {
  pairAgain: string | null;
  code: string;
  address: string;
  typed: boolean;
  confirmable: string | null;
  confirmed: boolean;
  pending: boolean;
  retrying: boolean;
  codeProblem: string | null;
  addressProblem: string | null;
  problem: string | null;
  onCodeChange(code: string): void;
  onAddressChange(address: string): void;
  onConfirmedChange(confirmed: boolean): void;
  onSetup(): void;
  onSubmit(): void;
}) {
  const id = useId();

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{pairAgain !== null ? `Pair ${pairAgain} again` : "Add a server"}</DialogTitle>
        <DialogDescription>
          {pairAgain !== null
            ? "It keeps its name and its missions. You need a new link from it."
            : "Pair with a computer that already runs Chef."}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Get a link from the server</span>
        <CommandLine label="command" command="chef-daemon pair" />
        <p className="text-xs text-muted-foreground">
          Run this on the server. If it has the Chef app, open Connections in its settings and
          choose Pair a device.
        </p>
      </div>
      <FieldGroup>
        <Field data-invalid={codeProblem ? true : undefined}>
          <FieldLabel htmlFor={`${id}-code`}>Link or code</FieldLabel>
          <Input
            id={`${id}-code`}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder="chef://pair?…"
            aria-invalid={codeProblem !== null}
            value={code}
            disabled={pending}
            onChange={(event) => {
              onCodeChange(event.target.value);
            }}
          />
          {codeProblem ? (
            <FieldError>{codeProblem}</FieldError>
          ) : (
            !typed && (
              <FieldDescription>
                The link holds the address. If you type a code, Chef asks for the address too.
              </FieldDescription>
            )
          )}
        </Field>
        {typed && (
          <Field data-invalid={addressProblem ? true : undefined}>
            <FieldLabel htmlFor={`${id}-address`}>Address</FieldLabel>
            <Input
              id={`${id}-address`}
              autoComplete="off"
              spellCheck={false}
              placeholder="https://chef.example.com"
              aria-invalid={addressProblem !== null}
              value={address}
              disabled={pending}
              onChange={(event) => {
                onAddressChange(event.target.value);
              }}
            />
            {addressProblem ? (
              <FieldError>{addressProblem}</FieldError>
            ) : (
              <FieldDescription>
                Use https. Plain http only works on a private network like Tailscale.
              </FieldDescription>
            )}
          </Field>
        )}
        {confirmable && (
          <label htmlFor={`${id}-netbird`} className="flex items-start gap-3">
            <Checkbox
              id={`${id}-netbird`}
              className="mt-0.5"
              checked={confirmed}
              disabled={pending}
              aria-describedby={`${id}-netbird-help`}
              onCheckedChange={(checked) => {
                onConfirmedChange(checked);
              }}
            />
            <span className="min-w-0 flex-1">
              <span className="text-sm font-medium">This is the server's NetBird address</span>
              <span
                id={`${id}-netbird-help`}
                className="mt-0.5 block text-xs text-muted-foreground"
              >
                Chef will use http with {confirmable}. Keep NetBird on when you use this server: on
                another network, its token could be read.
              </span>
            </span>
          </label>
        )}
      </FieldGroup>
      {problem !== null && <CommandError message={problem} />}
      {pairAgain === null && (
        <div className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
          Chef isn't on the server yet?
          <Button type="button" variant="link" size="sm" disabled={pending} onClick={onSetup}>
            Set up a new server
          </Button>
        </div>
      )}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" aria-hidden />}
          {pending ? "Checking…" : retrying ? "Try again" : "Continue"}
        </Button>
      </DialogFooter>
    </form>
  );
}
