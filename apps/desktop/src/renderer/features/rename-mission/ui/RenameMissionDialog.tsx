import type { Mission } from "@chef/domain";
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

export interface RenameMissionDialogProps {
  mission: Mission;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function RenameMissionDialog({
  mission,
  open,
  onOpenChange,
}: RenameMissionDialogProps): ReactElement {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(mission.name);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (open) {
      setName(mission.name);
      setPending(false);
    }
  }, [open, mission.name]);

  const trimmed = name.trim();
  const canSave = !pending && trimmed.length > 0 && trimmed !== mission.name;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (!canSave) return;
    setPending(true);

    try {
      await desktop.request({ type: "rename-mission", missionId: mission.id, name: trimmed });
      onOpenChange(false);
    } catch (failure) {
      toast.error(`Couldn't rename mission: ${userMessage(failure)}`);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent initialFocus={input}>
        <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
          <DialogHeader>
            <DialogTitle>Rename mission</DialogTitle>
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
