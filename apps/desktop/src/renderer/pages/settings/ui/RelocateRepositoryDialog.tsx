import { IconFolderOpen } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolderOpen";
import type { Project, Repository } from "@chef/domain";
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
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";

export function RelocateRepositoryDialog({
  project,
  repository,
}: {
  project: Project;
  repository: Repository;
}) {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setSession(session + 1);
        setOpen(next);
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <DialogTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Change location of ${repository.name}`}
                  className="text-muted-foreground"
                />
              }
            />
          }
        >
          <IconFolderOpen aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>Change location</TooltipContent>
      </Tooltip>
      <DialogContent>
        <RelocateRepositoryForm
          key={session}
          project={project}
          repository={repository}
          onDone={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function RelocateRepositoryForm({
  project,
  repository,
  onDone,
}: {
  project: Project;
  repository: Repository;
  onDone(): void;
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [path, setPath] = useState(repository.repositoryPath);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const trimmed = path.trim();
  const canSave = !pending && trimmed.length > 0 && trimmed !== repository.repositoryPath;

  useEffect(() => {
    if (error) input.current?.focus();
  }, [error]);

  async function browse() {
    try {
      const directory = await desktop.chooseDirectory();

      if (directory === null) return;
      setPath(directory);
      setError(undefined);
    } catch (failure) {
      setError(userMessage(failure));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canSave) return;
    setPending(true);
    setError(undefined);

    try {
      await desktop.request({
        type: "relocate-repository",
        projectId: project.id,
        repositoryId: repository.id,
        path: trimmed,
      });
    } catch (failure) {
      setError(userMessage(failure));
      setPending(false);

      return;
    }

    onDone();
    toast.success(`${repository.name} location updated`);
  }

  return (
    <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
      <DialogHeader>
        <DialogTitle>Change location of {repository.name}</DialogTitle>
        <DialogDescription>
          Point Chef to another local checkout of this repository. New threads use it; existing
          threads keep their workspaces. The current folder stays on disk.
        </DialogDescription>
      </DialogHeader>
      <Field data-invalid={error !== undefined || undefined}>
        <FieldLabel htmlFor={inputId}>Repository path</FieldLabel>
        <div className="flex gap-2">
          <Input
            ref={input}
            id={inputId}
            value={path}
            disabled={pending}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={error !== undefined || undefined}
            className="flex-1"
            onChange={(event) => {
              setPath(event.target.value);
              setError(undefined);
            }}
          />
          <Button type="button" variant="outline" disabled={pending} onClick={() => void browse()}>
            Browse…
          </Button>
        </div>
        {error ? (
          <FieldError>{error}</FieldError>
        ) : (
          <FieldDescription>
            {repository.remoteUrl
              ? `The checkout must use the same origin: ${repository.remoteUrl}`
              : "Use the absolute path to a local Git checkout."}
          </FieldDescription>
        )}
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onDone}>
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
