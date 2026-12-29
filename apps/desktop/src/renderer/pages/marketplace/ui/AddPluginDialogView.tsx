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
import { useEffect, useId, useRef } from "react";

import { CommandError } from "../../../shared/ui/command-error";

export function AddPluginDialogView({
  source,
  invalid,
  error,
  pending,
  onSourceChange,
  onSubmit,
  onClose,
}: {
  source: string;
  invalid: string | undefined;
  error: string | undefined;
  pending: boolean;
  onSourceChange(source: string): void;
  onSubmit(): void;
  onClose(): void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (invalid) input.current?.focus();
  }, [invalid]);

  return (
    <Dialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={!pending}>
        <form
          className="grid gap-4"
          aria-label="Add a plug-in"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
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
                  onSourceChange(event.target.value);
                }}
              />
              {invalid ? (
                <FieldError>{invalid}</FieldError>
              ) : (
                <FieldDescription>
                  Use npm:name, npm:name@1.2.3, an npmjs.com or Git link, or the full path to a
                  folder on this computer.
                </FieldDescription>
              )}
            </Field>
          </FieldGroup>
          {pending && (
            <div className="grid gap-2" role="status">
              <Progress value={null} aria-label={`Installing ${source.trim()}`} />
              <p className="text-sm text-muted-foreground">Installing {source.trim()}…</p>
            </div>
          )}
          {error && <CommandError message={error} />}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => onClose()}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending} aria-busy={pending || undefined}>
              {pending && <Spinner data-icon="inline-start" aria-hidden />}
              {pending ? "Installing…" : "Install"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
