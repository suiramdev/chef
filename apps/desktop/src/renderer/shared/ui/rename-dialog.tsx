import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { toast } from "sonner";

import { userMessage } from "../api";

export interface RenameDialogProps {
  subject: "mission" | "conversation";
  name: string;
  maxLength?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRename: (name: string) => Promise<void>;
}

export function RenameDialog({
  subject,
  name: current,
  maxLength,
  open,
  onOpenChange,
  onRename,
}: RenameDialogProps): ReactElement {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(current);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (open) {
      setName(current);
      setPending(false);
    }
  }, [open, current]);

  const trimmed = name.trim();
  const canSave = !pending && trimmed.length > 0 && trimmed !== current;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (!canSave) return;
    setPending(true);

    try {
      await onRename(trimmed);
      onOpenChange(false);
    } catch (failure) {
      toast.error(`Couldn't rename ${subject}: ${userMessage(failure)}`);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent initialFocus={input}>
        <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
          <DialogHeader>
            <DialogTitle>Rename {subject}</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={inputId}>Name</FieldLabel>
            <Input
              ref={input}
              id={inputId}
              value={name}
              maxLength={maxLength}
              disabled={pending}
              onChange={(event) => setName(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
            />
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
            <Button type="submit" disabled={!canSave}>
              {pending ? <Spinner data-icon="inline-start" aria-hidden /> : null}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
