import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { type RefObject, useId, useState } from "react";

import { userMessage } from "../../../shared/api";

export function NameEditor({
  name: current,
  hint,
  inputRef,
  rename,
  onClose,
}: {
  name: string;
  hint: string;
  inputRef: RefObject<HTMLInputElement | null>;
  rename(name: string): Promise<void>;
  onClose(): void;
}) {
  const [name, setName] = useState(current);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hintId = useId();

  const save = async () => {
    const value = name.trim();

    if (!value || value.length > 64) {
      setError("Enter a name between 1 and 64 characters.");

      return;
    }

    if (value === current) {
      onClose();

      return;
    }

    setPending(true);
    setError(null);

    try {
      await rename(value);
      onClose();
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      setPending(false);
    }
  };

  return (
    <form
      className="min-w-0 flex-1"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Input
          ref={inputRef}
          autoFocus
          aria-label={`Name for ${current}`}
          aria-describedby={hintId}
          aria-invalid={error !== null}
          autoComplete="off"
          maxLength={64}
          className="w-70"
          value={name}
          disabled={pending}
          onChange={(event) => setName(event.target.value)}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !pending) {
              event.preventDefault();
              onClose();
            }
          }}
        />
        <Button type="submit" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" aria-hidden />}Save
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={onClose}>
          Cancel
        </Button>
      </div>
      <p id={hintId} className="mt-1.5 text-xs text-muted-foreground">
        {hint} Enter saves, Esc cancels.
      </p>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
