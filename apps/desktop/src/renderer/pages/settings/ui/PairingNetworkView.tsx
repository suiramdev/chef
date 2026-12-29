import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { Spinner } from "@chef/ui/components/spinner";
import { type ReactNode, useId, useState } from "react";

import { CommandError } from "../../../shared/ui/command-error";
import { Disclosure } from "./Disclosure";

export function PairingNetworkOption({
  value,
  label,
  description,
  badge,
  selectable,
  chosen,
}: {
  value: string;
  label: string;
  description: string;
  badge: "Detected" | "Not running" | null;
  selectable: boolean;
  chosen: boolean;
}) {
  const id = useId();

  return (
    <label
      htmlFor={id}
      className={`flex items-start gap-3 rounded-lg border px-3 py-3 ${
        selectable ? "cursor-pointer" : "text-muted-foreground"
      } ${chosen ? "border-foreground/40 bg-muted/40" : ""}`}
    >
      <RadioGroupItem
        id={id}
        value={value}
        className="mt-0.5"
        disabled={!selectable}
        aria-describedby={`${id}-help`}
      />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
          {label}
          {badge && (
            <Badge variant={badge === "Detected" ? "secondary" : "outline"} size="sm">
              {badge}
            </Badge>
          )}
        </span>
        <span id={`${id}-help`} className="mt-0.5 block text-sm text-muted-foreground">
          {description}
        </span>
      </span>
    </label>
  );
}

export function PairingNetworkView({
  here,
  detected,
  folded,
  option,
  chosenLabel,
  chosenBadge,
  chosenDescription,
  publicUrl,
  portText,
  portProblem,
  publicUrlProblem,
  listenerProblem,
  pending,
  onOptionChange,
  onPublicUrlChange,
  onPortTextChange,
  onSubmit,
  children,
}: {
  here: string;
  detected: boolean;
  folded: boolean;
  option: string;
  chosenLabel: string | undefined;
  chosenBadge: string | null | undefined;
  chosenDescription: string | undefined;
  publicUrl: string;
  portText: string;
  portProblem: string | null;
  publicUrlProblem: string | null;
  listenerProblem: string | null;
  pending: boolean;
  onOptionChange(option: string): void;
  onPublicUrlChange(publicUrl: string): void;
  onPortTextChange(portText: string): void;
  onSubmit(): void;
  children: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const needsSettings = portProblem !== null || publicUrlProblem !== null;

  const settings = (
    <>
      <RadioGroup
        aria-label={`How devices reach ${here}`}
        value={option}
        disabled={pending}
        onValueChange={(value) => onOptionChange(String(value))}
      >
        {children}
      </RadioGroup>
      {option === "loopback" && (
        <Field data-invalid={publicUrlProblem !== null ? true : undefined}>
          <FieldLabel htmlFor={`${id}-url`}>Https address</FieldLabel>
          <Input
            id={`${id}-url`}
            autoComplete="off"
            spellCheck={false}
            placeholder="https://studio.tail1234.ts.net"
            aria-invalid={publicUrlProblem !== null}
            value={publicUrl}
            disabled={pending}
            onChange={(event) => onPublicUrlChange(event.target.value)}
          />
          {publicUrlProblem !== null ? (
            <FieldError>{publicUrlProblem}</FieldError>
          ) : (
            <FieldDescription>
              The address other devices open. It must forward to 127.0.0.1:{portText}.
            </FieldDescription>
          )}
        </Field>
      )}
      {(folded || portProblem !== null) && (
        <Field data-invalid={portProblem !== null ? true : undefined}>
          <FieldLabel htmlFor={`${id}-port`}>Port</FieldLabel>
          <Input
            id={`${id}-port`}
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={portProblem !== null}
            value={portText}
            disabled={pending}
            onChange={(event) => onPortTextChange(event.target.value)}
          />
          {portProblem !== null && <FieldError>{portProblem}</FieldError>}
        </Field>
      )}
    </>
  );

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();

        onSubmit();
      }}
    >
      <DialogHeader>
        <DialogTitle>Let devices connect to {here}?</DialogTitle>
        <DialogDescription>
          {!detected
            ? "Chef found no private network. Start one, or use your own https address."
            : "You only do this once. Only devices you pair can use Chef here."}
        </DialogDescription>
      </DialogHeader>
      {folded ? (
        <div className="min-w-0 divide-y overflow-hidden rounded-lg border">
          <div className="px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
              Through {option === "loopback" ? "your own https address" : chosenLabel}
              {chosenBadge && (
                <Badge variant="secondary" size="sm">
                  {chosenBadge}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground">{chosenDescription}</p>
          </div>
          <Disclosure
            label="Network and port"
            value={`Port ${portText}`}
            open={open || needsSettings}
            onOpenChange={setOpen}
          >
            <div className="flex flex-col gap-4 p-4">{settings}</div>
          </Disclosure>
        </div>
      ) : (
        settings
      )}
      {listenerProblem !== null && <CommandError message={listenerProblem} />}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" aria-hidden />}
          Turn on and show code
        </Button>
      </DialogFooter>
    </form>
  );
}
