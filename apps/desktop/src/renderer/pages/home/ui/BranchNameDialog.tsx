import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldError, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";

export interface BranchNameDialogProps {
  open: boolean;
  pending: boolean;
  error: string | undefined;
  onOpenChange: (open: boolean) => void;
  onSubmit: (branch: string) => void;
  onEdit: () => void;
}

export function BranchNameDialog({
  open,
  pending,
  error,
  onOpenChange,
  onSubmit,
  onEdit,
}: BranchNameDialogProps): ReactElement {
  const inputId = useId();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [branch, setBranch] = useState("");

  useEffect(() => {
    if (open) setBranch("");
  }, [open]);

  useEffect(() => {
    if (error) input.current?.focus();
  }, [error]);

  const trimmed = branch.trim();

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    if (!pending && trimmed) onSubmit(trimmed);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent initialFocus={input}>
        <form className="grid gap-4" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Name your workspace</DialogTitle>
            <DialogDescription>
              Chef creates a worktree on this new branch in each Repository of the Project.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor={inputId}>Branch name</FieldLabel>
            <Input
              ref={input}
              id={inputId}
              value={branch}
              placeholder="feature/login"
              autoComplete="off"
              spellCheck={false}
              disabled={pending}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => {
                setBranch(event.target.value);
                onEdit();
              }}
            />
            {error && <FieldError id={errorId}>{error}</FieldError>}
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !trimmed}>
              {pending ? <Spinner data-icon="inline-start" aria-hidden /> : null}
              Create workspace
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
