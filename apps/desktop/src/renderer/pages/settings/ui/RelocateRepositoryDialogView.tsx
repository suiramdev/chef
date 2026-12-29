import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import { useId, type ReactNode, type Ref } from "react";

export function RelocateRepositoryDialogView({
  name,
  open,
  onOpenChange,
  children,
}: {
  name: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger
          render={
            <DialogTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Change location of ${name}`}
                />
              }
            />
          }
        >
          <IconFolderOpen aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>Change location</TooltipContent>
      </Tooltip>
      <DialogContent>{children}</DialogContent>
    </Dialog>
  );
}

export function RelocateRepositoryFormView({
  inputRef,
  name,
  remoteUrl,
  path,
  pending,
  canSave,
  error,
  onPathChange,
  onBrowse,
  onSubmit,
  onCancel,
}: {
  inputRef?: Ref<HTMLInputElement>;
  name: string;
  remoteUrl: string | null;
  path: string;
  pending: boolean;
  canSave: boolean;
  error: string | undefined;
  onPathChange(path: string): void;
  onBrowse(): void;
  onSubmit(): void;
  onCancel(): void;
}) {
  const inputId = useId();

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();

        if (canSave) onSubmit();
      }}
    >
      <DialogHeader>
        <DialogTitle>Change location of {name}</DialogTitle>
        <DialogDescription>
          Point Chef to another local checkout of this repository. New missions use it; existing
          missions keep their workspaces. The current folder stays on disk.
        </DialogDescription>
      </DialogHeader>
      <Field data-invalid={error !== undefined || undefined}>
        <FieldLabel htmlFor={inputId}>Repository path</FieldLabel>
        <div className="flex gap-2">
          <Input
            ref={inputRef}
            id={inputId}
            value={path}
            disabled={pending}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={error !== undefined || undefined}
            className="flex-1"
            onChange={(event) => {
              onPathChange(event.target.value);
            }}
          />
          <Button type="button" variant="outline" disabled={pending} onClick={() => onBrowse()}>
            Browse…
          </Button>
        </div>
        {error ? (
          <FieldError>{error}</FieldError>
        ) : (
          <FieldDescription>
            {remoteUrl
              ? `The checkout must use the same origin: ${remoteUrl}`
              : "Use the absolute path to a local Git checkout."}
          </FieldDescription>
        )}
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!canSave}>
          {pending && <Spinner data-icon="inline-start" aria-hidden />}
          Save location
        </Button>
      </DialogFooter>
    </form>
  );
}
