import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { IconCheck } from "@pixilui/icons/react/check";
import { useId, type ReactNode } from "react";

import { CommandError } from "../../../shared/ui/command-error";
import { EntryRow, SkillEntryIcon } from "./MarketplaceLayout";

export function RequiredSkill({
  kind,
  category,
  name,
  summary,
  installed,
}: {
  kind: "skill" | "pack";
  category: string;
  name: string;
  summary: string;
  installed: boolean;
}) {
  return (
    <EntryRow
      layout="list"
      media={<SkillEntryIcon kind={kind} category={category} />}
      name={name}
      description={summary}
    >
      {installed ? (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <IconCheck aria-hidden="true" className="size-4 text-gain" />
          Already installed
        </span>
      ) : (
        <Badge variant="outline">New</Badge>
      )}
    </EntryRow>
  );
}

export function InstallAgentDialogView({
  agent,
  description,
  name,
  nameLimit,
  problem,
  error,
  pending,
  onNameChange,
  onSubmit,
  onClose,
  children,
}: {
  agent: string;
  description: string;
  name: string;
  nameLimit: number;
  problem: string | undefined;
  error: string | undefined;
  pending: boolean;
  onNameChange(name: string): void;
  onSubmit(): void;
  onClose(): void;
  children: ReactNode;
}) {
  const id = useId();

  return (
    <Dialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={!pending}>
        <form
          className="grid min-w-0 gap-4"
          aria-label={`Install ${agent}`}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <DialogHeader>
            <DialogTitle>Install {agent}?</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <Field data-invalid={problem !== undefined || undefined}>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              id={`${id}-name`}
              value={name}
              disabled={pending}
              maxLength={nameLimit}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={problem !== undefined || undefined}
              onChange={(event) => onNameChange(event.target.value)}
            />
            {problem ? (
              <FieldError>{problem}</FieldError>
            ) : (
              <FieldDescription>Mention it as @{name.trim()}.</FieldDescription>
            )}
          </Field>
          {children && (
            <div className="min-w-0">
              <h3 className="mb-2 text-sm font-medium">Installed with it</h3>
              <ul className="divide-y overflow-hidden rounded-lg border">{children}</ul>
            </div>
          )}
          {error && <CommandError message={error} />}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || problem !== undefined}>
              {pending && <Spinner data-icon="inline-start" aria-hidden />}
              {pending ? "Installing…" : "Install"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
