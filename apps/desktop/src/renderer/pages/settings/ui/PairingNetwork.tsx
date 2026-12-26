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
import { useId, useState } from "react";

import { CommandError } from "../../../shared/ui/command-error";
import type { RemoteAccessAdapter } from "../api/remote-access";
import { initialChoice, networkOptions, type RemoteListener } from "../model/devices";
import { useListener } from "../model/use-listener";
import { Disclosure } from "./Disclosure";

export function PairingNetwork({
  listener,
  here,
  adapter,
  applyListener,
  onReady,
}: {
  listener: RemoteListener;
  here: string;
  adapter: RemoteAccessAdapter;
  applyListener(listener: RemoteListener): void;
  onReady(listener: RemoteListener): void;
}) {
  const id = useId();
  const options = networkOptions(listener, here);
  const detected = options.filter((option) => option.badge === "Detected");
  const [folded] = useState(
    () => detected.length === 1 && initialChoice(listener).option === detected[0]?.key,
  );

  const [open, setOpen] = useState(false);
  const controls = useListener({
    listener,
    here,
    adapter,
    applyListener: (next) => {
      applyListener(next);

      if (next.state === "listening") onReady(next);
    },
  });

  const { choice, problem, pending } = controls;
  const chosen = options.find((option) => option.key === choice.option);
  const needsSettings = problem?.field === "port" || problem?.field === "publicUrl";

  const settings = (
    <>
      <RadioGroup
        aria-label={`How devices reach ${here}`}
        value={choice.option}
        disabled={pending}
        onValueChange={(value) => {
          const option = options.find((entry) => entry.key === value);

          if (option?.selectable) controls.choose(option.key);
        }}
      >
        {options.map((option) => (
          <label
            key={option.key}
            htmlFor={`${id}-${option.key}`}
            className={`flex items-start gap-3 rounded-lg border px-3 py-3 ${
              option.selectable ? "cursor-pointer" : "text-muted-foreground"
            } ${choice.option === option.key ? "border-foreground/40 bg-muted/40" : ""}`}
          >
            <RadioGroupItem
              id={`${id}-${option.key}`}
              value={option.key}
              className="mt-0.5"
              disabled={!option.selectable}
              aria-describedby={`${id}-${option.key}-help`}
            />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {option.label}
                {option.badge && (
                  <Badge variant={option.badge === "Detected" ? "secondary" : "outline"} size="sm">
                    {option.badge}
                  </Badge>
                )}
              </span>
              <span
                id={`${id}-${option.key}-help`}
                className="mt-0.5 block text-sm text-muted-foreground"
              >
                {folded && option.badge === "Detected" ? `Found on ${here}.` : option.description}
              </span>
            </span>
          </label>
        ))}
      </RadioGroup>
      {choice.option === "loopback" && (
        <Field data-invalid={problem?.field === "publicUrl" ? true : undefined}>
          <FieldLabel htmlFor={`${id}-url`}>Https address</FieldLabel>
          <Input
            id={`${id}-url`}
            autoComplete="off"
            spellCheck={false}
            placeholder="https://studio.tail1234.ts.net"
            aria-invalid={problem?.field === "publicUrl"}
            value={controls.publicUrl}
            disabled={pending}
            onChange={(event) => controls.setPublicUrl(event.target.value)}
          />
          {problem?.field === "publicUrl" ? (
            <FieldError>{problem.message}</FieldError>
          ) : (
            <FieldDescription>
              The address other devices open. It must forward to 127.0.0.1:{controls.portText}.
            </FieldDescription>
          )}
        </Field>
      )}
      {(folded || problem?.field === "port") && (
        <Field data-invalid={problem?.field === "port" ? true : undefined}>
          <FieldLabel htmlFor={`${id}-port`}>Port</FieldLabel>
          <Input
            id={`${id}-port`}
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={problem?.field === "port"}
            value={controls.portText}
            disabled={pending}
            onChange={(event) => controls.setPortText(event.target.value)}
          />
          {problem?.field === "port" && <FieldError>{problem.message}</FieldError>}
        </Field>
      )}
    </>
  );

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();

        if (choice.option === "loopback" && controls.publicUrl.trim() === "") {
          controls.requirePublicUrl();

          return;
        }

        void controls.enable();
      }}
    >
      <DialogHeader>
        <DialogTitle>Let devices connect to {here}?</DialogTitle>
        <DialogDescription>
          {detected.length === 0
            ? "Chef found no private network. Start one, or use your own https address."
            : "You only do this once. Only devices you pair can use Chef here."}
        </DialogDescription>
      </DialogHeader>
      {folded ? (
        <div className="min-w-0 divide-y overflow-hidden rounded-lg border">
          <div className="px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
              Through {choice.option === "loopback" ? "your own https address" : chosen?.label}
              {chosen?.badge && (
                <Badge variant="secondary" size="sm">
                  {chosen.badge}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground">{chosen?.description}</p>
          </div>
          <Disclosure
            label="Network and port"
            value={`Port ${controls.portText}`}
            open={open || needsSettings}
            onOpenChange={setOpen}
          >
            <div className="flex flex-col gap-4 p-4">{settings}</div>
          </Disclosure>
        </div>
      ) : (
        settings
      )}
      {problem?.field === "listener" && <CommandError message={problem.message} />}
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
