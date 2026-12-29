import type { Project, Repository } from "@chef/domain";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import {
  RelocateRepositoryDialogView,
  RelocateRepositoryFormView,
} from "./RelocateRepositoryDialogView";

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
    <RelocateRepositoryDialogView
      name={repository.name}
      open={open}
      onOpenChange={(next) => {
        if (next) setSession(session + 1);
        setOpen(next);
      }}
    >
      <RelocateRepositoryForm
        key={session}
        project={project}
        repository={repository}
        onDone={() => setOpen(false)}
      />
    </RelocateRepositoryDialogView>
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

  async function submit() {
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
    <RelocateRepositoryFormView
      inputRef={input}
      name={repository.name}
      remoteUrl={repository.remoteUrl}
      path={path}
      pending={pending}
      canSave={canSave}
      error={error}
      onPathChange={(next) => {
        setPath(next);
        setError(undefined);
      }}
      onBrowse={() => void browse()}
      onSubmit={() => void submit()}
      onCancel={onDone}
    />
  );
}
