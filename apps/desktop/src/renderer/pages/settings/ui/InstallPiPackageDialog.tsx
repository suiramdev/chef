import { IconCloudDownload } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCloudDownload";
import type { PiExtensionCatalog } from "@chef/domain";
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
import { CommandError } from "./CommandError";
import { TruncatedPath } from "./TruncatedPath";

export function InstallPiPackageDialog({
  open,
  onOpenChange,
  onInstalled,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  onInstalled(catalog: PiExtensionCatalog): void;
}) {
  const [pending, setPending] = useState(false);
  const [session, setSession] = useState(0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (next) setSession((value) => value + 1);
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={!pending}>
        <InstallForm
          key={session}
          pending={pending}
          setPending={setPending}
          onDone={(catalog) => {
            if (catalog) onInstalled(catalog);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

export function InstallPiPackageButton({ onClick }: { onClick(): void }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick}>
      <IconCloudDownload data-icon="inline-start" aria-hidden="true" />
      Install package
    </Button>
  );
}

function InstallForm({
  pending,
  setPending,
  onDone,
}: {
  pending: boolean;
  setPending(pending: boolean): void;
  onDone(catalog?: PiExtensionCatalog): void;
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
      const catalog = await desktop.changePiPackages({
        type: "install-pi-package",
        source: trimmed,
      });

      setPending(false);
      onDone(catalog);
      toast.success(
        <span className="flex min-w-0 items-center gap-1">
          <span className="shrink-0">Installed</span>
          <TruncatedPath path={trimmed} mono />
        </span>,
      );
    } catch (failure) {
      setError(userMessage(failure));
      setPending(false);
    }
  }

  return (
    <form
      className="grid gap-4"
      aria-label="Install package"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <DialogHeader>
        <DialogTitle>Install package</DialogTitle>
        <DialogDescription>
          Installs the package and its dependencies into Chef. Its extensions load in new
          conversations.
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
