import type { Task } from "@chef/domain";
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

import { desktop, userMessage } from "../../../shared/api";

export interface RenameTaskDialogProps {
  task: Task;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function RenameTaskDialog({
  task,
  open,
  onOpenChange,
}: RenameTaskDialogProps): ReactElement {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(task.name);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (open) {
      setName(task.name);
      setPending(false);
    }
  }, [open, task.name]);

  const trimmed = name.trim();
  const canSave = !pending && trimmed.length > 0 && trimmed !== task.name;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (!canSave) return;
    setPending(true);

    try {
      await desktop.request({ type: "rename-task", taskId: task.id, name: trimmed });
      onOpenChange(false);
    } catch (failure) {
      toast.error(`Couldn't rename task: ${userMessage(failure)}`);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent initialFocus={input}>
        <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
          <DialogHeader>
            <DialogTitle>Rename task</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={inputId}>Name</FieldLabel>
            <Input
              ref={input}
              id={inputId}
              value={name}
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
