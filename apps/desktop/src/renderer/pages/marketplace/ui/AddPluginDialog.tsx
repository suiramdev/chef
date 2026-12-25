import { packageName } from "@chef/client-runtime/pi-package-name";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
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
import { Progress } from "@chef/ui/components/progress";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { useMarketplaceStore } from "../model/store";

export function AddPluginDialog({ onClose }: { onClose(): void }) {
  const [pending, setPending] = useState(false);

  return (
    <Dialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={!pending}>
        <InstallForm pending={pending} setPending={setPending} onDone={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function InstallForm({
  pending,
  setPending,
  onDone,
}: {
  pending: boolean;
  setPending(pending: boolean): void;
  onDone(): void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState("");
  const [invalid, setInvalid] = useState<string>();
  const [error, setError] = useState<string>();
  const trimmed = source.trim();

  useEffect(() => {
    if (invalid) input.current?.focus();
  }, [invalid]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (pending) return;

    if (trimmed.length === 0 || /\s/.test(trimmed)) {
      setInvalid("Enter npm:name, a Git or https URL, or the full path to a folder.");

      return;
    }

    setPending(true);
    setInvalid(undefined);
    setError(undefined);

    try {
      await useMarketplaceStore
        .getState()
        .changePlugins(() =>
          desktop.changePiPackages({ type: "install-pi-package", source: trimmed }),
        );

      setPending(false);
      onDone();
      toast.success(`Installed ${packageName(trimmed)}`);
    } catch (failure) {
      setError(userMessage(failure));
      setPending(false);
    }
  }

  return (
    <form
      className="grid gap-4"
      aria-label="Add a plug-in"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <DialogHeader>
        <DialogTitle>Add a plug-in</DialogTitle>
        <DialogDescription>
          Installs a Chef plug-in or a Pi package. It runs with your permissions and can change
          anything in Chef, including approvals, so only add ones you trust.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={invalid !== undefined || undefined}>
          <FieldLabel htmlFor={`${id}-source`}>Source</FieldLabel>
          <Input
            ref={input}
            id={`${id}-source`}
            value={source}
            disabled={pending}
            spellCheck={false}
            autoComplete="off"
            placeholder="npm:pi-claude-bridge"
            aria-invalid={invalid !== undefined || undefined}
            onChange={(event) => {
              setSource(event.target.value);
              setInvalid(undefined);
            }}
          />
          {invalid ? (
            <FieldError>{invalid}</FieldError>
          ) : (
            <FieldDescription>
              Use npm:name, npm:name@1.2.3, a Git or https URL, or the full path to a folder on this
              computer.
            </FieldDescription>
          )}
        </Field>
      </FieldGroup>
      {pending && (
        <div className="grid gap-2" role="status">
          <Progress value={null} aria-label={`Installing ${trimmed}`} />
          <p className="text-sm text-muted-foreground">Installing {trimmed}…</p>
        </div>
      )}
      {error && <CommandError message={error} />}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={() => onDone()}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner data-icon="inline-start" aria-hidden />}
          {pending ? "Installing…" : "Install"}
        </Button>
      </DialogFooter>
    </form>
  );
}
