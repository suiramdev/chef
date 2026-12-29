import { Button } from "@chef/ui/components/button";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { useId, useState } from "react";

import { userMessage } from "../../../shared/api";

export function PairedDevice({
  name: current,
  access,
  here,
  rename,
  onDone,
  onPairAnother,
}: {
  name: string;
  access: string;
  here: string;
  rename(name: string): Promise<void>;
  onDone(): void;
  onPairAnother(): void;
}) {
  const id = useId();
  const [name, setName] = useState(current);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finish = async (next: () => void) => {
    const value = name.trim();

    if (value === current) {
      next();

      return;
    }

    if (!value || value.length > 64) {
      setError("Enter a name between 1 and 64 characters.");

      return;
    }

    setPending(true);
    setError(null);

    try {
      await rename(value);
      next();
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      setPending(false);
    }
  };

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        void finish(onDone);
      }}
    >
      <DialogHeader>
        <DialogTitle>{current} is paired</DialogTitle>
        <DialogDescription>
          {access} on {here}. The code no longer works.
        </DialogDescription>
      </DialogHeader>
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor={id}>Name</FieldLabel>
        <Input
          id={id}
          autoFocus
          autoComplete="off"
          maxLength={64}
          value={name}
          disabled={pending}
          aria-invalid={error !== null}
          onChange={(event) => setName(event.target.value)}
        />
        {error ? (
          <FieldError>{error}</FieldError>
        ) : (
          <FieldDescription>Shown on {here} only.</FieldDescription>
        )}
      </Field>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => void finish(onPairAnother)}
        >
          Pair another
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" aria-hidden />}
          Done
        </Button>
      </DialogFooter>
    </form>
  );
}
