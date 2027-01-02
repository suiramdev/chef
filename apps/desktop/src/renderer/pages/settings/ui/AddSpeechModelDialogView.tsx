import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { useId, useState, type ReactNode } from "react";

import { CommandError } from "../../../shared/ui/command-error";
import { SettingsCard } from "./SettingsLayout";

export function AddSpeechModelDialogView({
  open,
  title,
  example,
  searching,
  searched,
  error,
  children,
  onOpenChange,
  onSearch,
}: {
  open: boolean;
  title: string;
  example: string;
  searching: boolean;
  searched: boolean;
  error?: string;
  children?: ReactNode;
  onOpenChange(open: boolean): void;
  onSearch(query: string): void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Models come from their authors on Hugging Face, and Chef hasn't reviewed them. They run
            on this computer.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();

            if (query.trim() && !searching) onSearch(query.trim());
          }}
        >
          <Field>
            <FieldLabel htmlFor={`${id}-query`}>Model</FieldLabel>
            <div className="flex gap-2">
              <Input
                id={`${id}-query`}
                className="flex-1"
                value={query}
                placeholder={example}
                maxLength={200}
                autoComplete="off"
                spellCheck={false}
                aria-describedby={`${id}-help`}
                onChange={(event) => setQuery(event.target.value)}
              />
              <Button type="submit" loading={searching} disabled={!query.trim()}>
                Search
              </Button>
            </div>
            <FieldDescription id={`${id}-help`}>
              Search by name, or paste a link to a model.
            </FieldDescription>
          </Field>
        </form>
        {error && <CommandError message={error} />}
        <div role="region" aria-label="Results" aria-live="polite">
          {searched && !searching && !error && !children && (
            <p className="text-body text-muted-foreground">
              No model that Chef can run matches. Try another name.
            </p>
          )}
          {searched && !searching && !error && children && <SettingsCard>{children}</SettingsCard>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function FoundSpeechModelView({
  name,
  details,
  problem,
  added,
  disabled,
  onAdd,
}: {
  name: string;
  details: string;
  problem?: string;
  added: boolean;
  disabled: boolean;
  onAdd(): void;
}) {
  return (
    <div role="group" aria-label={name} className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-body weight-semibold break-all">{name}</p>
        <p className="mt-0.5 text-caption text-muted-foreground">{details}</p>
        {problem && <p className="mt-1 text-body">{problem}</p>}
      </div>
      {!problem && (
        <Button
          size="sm"
          disabled={disabled || added}
          aria-label={added ? `${name} is added` : `Download ${name}`}
          onClick={onAdd}
        >
          {added ? "Added" : "Download"}
        </Button>
      )}
    </div>
  );
}
