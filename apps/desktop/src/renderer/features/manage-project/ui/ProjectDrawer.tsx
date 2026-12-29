import { cloneFolderName, projectFolderName, remoteKey, type Project } from "@chef/domain";
import type { createSheetHandle } from "@chef/ui/components/sheet";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { toast } from "sonner";

import { RepositoryIcon } from "../../../entities/repository";
import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { projectImageFromFile } from "../lib/project-image";
import type { RepositoryDraft } from "../model/draft";
import {
  ProjectDrawerView,
  ProjectFormView,
  ProjectImageFieldView,
  ProjectNameFieldView,
  ProjectRepositoriesView,
  SelectedRepositoryRowView,
} from "./ProjectDrawerView";
import { RepositoryPicker } from "./RepositoryPicker";

export function ProjectDrawer({
  project,
  trigger,
  handle,
  onCreated,
}: {
  project?: Project;
  trigger?: ReactElement;
  handle?: ReturnType<typeof createSheetHandle>;
  onCreated?(projectId: string): void;
}) {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  const current = useRef({ open: false, session: 0 });

  return (
    <ProjectDrawerView
      trigger={trigger}
      handle={handle}
      open={open}
      onOpenChange={(next) => {
        current.current = { open: next, session: next ? session + 1 : session };

        if (next) setSession(session + 1);
        setOpen(next);
      }}
    >
      <ProjectForm
        key={session}
        project={project}
        isCurrent={() => current.current.open && current.current.session === session}
        onDone={() => {
          current.current.open = false;
          setOpen(false);
        }}
        onCreated={onCreated}
      />
    </ProjectDrawerView>
  );
}

function ProjectForm({
  project,
  isCurrent,
  onDone,
  onCreated,
}: {
  project?: Project;
  isCurrent(): boolean;
  onDone(): void;
  onCreated?(projectId: string): void;
}) {
  const navigate = useNavigate();
  const { view, server } = useDesktopState();
  const [name, setName] = useState(project?.name ?? "");
  const [image, setImage] = useState(project?.image ?? null);
  const [drafts, setDrafts] = useState<ReadonlyArray<RepositoryDraft>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{
    message: string;
    field?: "name" | "source" | "image";
    index?: number;
  }>();

  const nameInput = useRef<HTMLInputElement>(null);
  const imageButton = useRef<HTMLButtonElement>(null);
  const rows = useRef<Array<HTMLLIElement | null>>([]);

  useEffect(() => {
    if (!error) return;
    if (error.field === "name") nameInput.current?.focus();
    else if (error.field === "image") imageButton.current?.focus();
    else if (error.index !== undefined) rows.current[error.index]?.focus();
  }, [error]);

  const projectsDirectory =
    view.status === "ready" ? view.snapshot.projectsDirectory : "~/.chef/projects";

  const folder = `${projectsDirectory}/${projectFolderName(name.trim() || project?.name || "")}`;
  const clones = drafts.filter((draft) => draft.source.type === "clone").length;
  const renamed = project !== undefined && name.trim() !== project.name;
  const imageChanged = image !== (project?.image ?? null);
  const unchanged = project !== undefined && !renamed && !imageChanged && drafts.length === 0;

  const attached = new Set(
    (project?.repositories ?? []).flatMap((repository) => [
      `local:${repository.repositoryPath}`,
      ...(repository.remoteUrl ? [remoteKey(repository.remoteUrl)] : []),
    ]),
  );

  const selected = new Set(drafts.map((draft) => draft.key));

  function toggle(draft: RepositoryDraft) {
    setError(undefined);
    setDrafts((items) =>
      items.some((item) => item.key === draft.key)
        ? items.filter((item) => item.key !== draft.key)
        : [...items, draft],
    );

    if (!project && !name.trim() && !selected.has(draft.key))
      setName(draft.label.split("/").at(-1) ?? draft.label);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy) return;
    if (!name.trim()) {
      setError({ message: "Give this project a name.", field: "name" });

      return;
    }

    if (unchanged) return;
    setBusy(true);
    setError(undefined);
    const sources = drafts.map((draft) => draft.source);

    try {
      let createdProjectId: string | undefined;

      if (!project) {
        const created = await desktop.createProject(
          { type: "create-project", name, sources },
          server?.id,
        );

        createdProjectId = created.projectId;

        if (image)
          await desktop
            .request({ type: "set-project-image", projectId: createdProjectId, image })
            .catch(() =>
              toast.error("Couldn't save the project image. Choose it again from Edit project."),
            );
      } else {
        if (renamed) await desktop.request({ type: "rename-project", projectId: project.id, name });

        if (imageChanged)
          await desktop.request({ type: "set-project-image", projectId: project.id, image });

        if (sources.length > 0)
          await desktop.request({
            type: "attach-repositories",
            projectId: project.id,
            sources,
          });
      }

      toast.success(
        !project
          ? "Project created"
          : sources.length > 0
            ? `${sources.length === 1 ? "Repository" : `${sources.length} repositories`} added to ${name.trim()}`
            : "Project saved",
      );

      if (!isCurrent()) return;
      onDone();

      if (createdProjectId && onCreated) onCreated(createdProjectId);
      else if (createdProjectId)
        await navigate({
          to: "/settings/projects/$projectId",
          params: { projectId: createdProjectId },
        });
    } catch (failure) {
      if (!isCurrent()) {
        toast.error(userMessage(failure));

        return;
      }

      setError({
        message: userMessage(failure),
        field:
          failure instanceof RequestError &&
          (failure.field === "name" || failure.field === "source")
            ? failure.field
            : undefined,
        index: failure instanceof RequestError ? failure.sourceIndex : undefined,
      });
    } finally {
      if (isCurrent()) setBusy(false);
    }
  }

  const submitLabel = !project
    ? "Create project"
    : drafts.length > 0
      ? `Add ${drafts.length === 1 ? "repository" : `${drafts.length} repositories`}`
      : "Save changes";

  return (
    <ProjectFormView
      title={project ? "Edit project" : server ? `Add project on ${server.name}` : "Add project"}
      description={
        project
          ? "Rename it, change its image or add repositories."
          : "Group the repositories behind one product."
      }
      busy={busy}
      error={error?.message}
      submitLabel={submitLabel}
      submitDisabled={busy || unchanged}
      progress={
        clones > 0
          ? `Cloning ${clones === 1 ? "1 repository" : `${clones} repositories`}…`
          : "Saving…"
      }
      onSubmit={(event) => void submit(event)}
    >
      <ProjectNameFieldView
        ref={nameInput}
        value={name}
        folder={folder}
        invalid={error?.field === "name"}
        onValueChange={(next) => {
          setName(next);

          if (error?.field === "name") setError(undefined);
        }}
      />

      <ProjectImageFieldView
        ref={imageButton}
        image={image}
        icon={
          <RepositoryIcon
            repository={
              project?.repositories.length === 1
                ? project.repositories[0]
                : !project && drafts.length === 1
                  ? drafts[0]
                  : undefined
            }
          />
        }
        invalid={error?.field === "image"}
        onChoose={(file) => {
          projectImageFromFile(file).then(
            (encoded) => {
              setImage(encoded);

              if (error?.field === "image") setError(undefined);
            },
            (failure: Error) => setError({ message: failure.message, field: "image" }),
          );
        }}
        onRemove={() => setImage(null)}
      />

      <ProjectRepositoriesView
        title={project ? "Add repositories" : "Repositories"}
        selected={drafts.length}
        hint={
          project
            ? `${project.repositories.length === 1 ? "1 repository" : `${project.repositories.length} repositories`} already in this project. Pick more below.`
            : "Pick repositories below, or create an empty project and add them later."
        }
        picker={<RepositoryPicker selected={selected} attached={attached} onToggle={toggle} />}
      >
        {drafts.map((draft, index) => (
          <SelectedRepositoryRowView
            key={draft.key}
            ref={(element) => {
              rows.current[index] = element;
            }}
            icon={<RepositoryIcon repository={draft} />}
            label={draft.label}
            location={
              draft.source.type === "local"
                ? draft.source.path
                : `${folder}/${cloneFolderName(draft.source.url)}`
            }
            failed={error?.index === index}
            onRemove={() => toggle(draft)}
          />
        ))}
      </ProjectRepositoriesView>
    </ProjectFormView>
  );
}
