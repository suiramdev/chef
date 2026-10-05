import { IconCrossSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossSmall";
import { IconLoader } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLoader";
import { cloneFolderName, projectFolderName, type Project } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@chef/ui/components/sheet";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { toast } from "sonner";

import { RepositoryIcon } from "../../../entities/repository";
import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { remoteKey, type RepositoryDraft } from "../model/draft";
import { RepositoryPicker } from "./RepositoryPicker";

export function ProjectDrawer({ project, trigger }: { project?: Project; trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  const [session, setSession] = useState(0);
  const current = useRef({ open: false, session: 0 });

  return (
    <Sheet
      open={open}
      onOpenChange={(next, details) => {
        if (details.event.type.startsWith("key")) setInstant(true);
        else if (details.reason === "outside-press") setInstant(false);

        // A fresh session per opening: late replies from a previous draft are ignored.
        current.current = { open: next, session: next ? session + 1 : session };

        if (next) setSession(session + 1);
        setOpen(next);
      }}
    >
      <SheetTrigger
        render={trigger}
        onPointerDown={() => setInstant(false)}
        onKeyDown={() => setInstant(true)}
      />
      <SheetContent
        side="right"
        instant={instant}
        closeLabel="Close"
        className="data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
        onKeyDownCapture={() => setInstant(true)}
        onPointerDownCapture={() => setInstant(false)}
      >
        <ProjectForm
          key={session}
          project={project}
          isCurrent={() => current.current.open && current.current.session === session}
          onDone={() => {
            current.current.open = false;
            setOpen(false);
          }}
        />
      </SheetContent>
    </Sheet>
  );
}

function ProjectForm({
  project,
  isCurrent,
  onDone,
}: {
  project?: Project;
  isCurrent(): boolean;
  onDone(): void;
}) {
  const navigate = useNavigate();
  const { view } = useDesktopState();
  const [name, setName] = useState(project?.name ?? "");
  const [drafts, setDrafts] = useState<ReadonlyArray<RepositoryDraft>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{
    message: string;
    field?: "name" | "source";
    index?: number;
  }>();

  const nameInput = useRef<HTMLInputElement>(null);
  const rows = useRef<Array<HTMLLIElement | null>>([]);

  useEffect(() => {
    if (!error) return;
    if (error.field === "name") nameInput.current?.focus();
    else if (error.index !== undefined) rows.current[error.index]?.focus();
  }, [error]);

  const projectsDirectory =
    view.status === "ready" ? view.snapshot.projectsDirectory : "~/.chef/projects";

  const folder = `${projectsDirectory}/${projectFolderName(name.trim() || project?.name || "")}`;
  const clones = drafts.filter((draft) => draft.source.type === "clone").length;
  const renamed = project !== undefined && name.trim() !== project.name;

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

    // Name the Project after its first repository until the user types one.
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

    if (project && !renamed && drafts.length === 0) return;
    setBusy(true);
    setError(undefined);
    const sources = drafts.map((draft) => draft.source);

    try {
      let createdProjectId: string | undefined;

      if (!project)
        createdProjectId = (await desktop.createProject({ type: "create-project", name, sources }))
          .projectId;
      else {
        // Rename first so new clones land in the folder named after the new name.
        if (renamed) await desktop.request({ type: "rename-project", projectId: project.id, name });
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
            : "Project name saved",
      );

      if (!isCurrent()) return;
      onDone();

      if (createdProjectId)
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
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
      <SheetHeader>
        <SheetTitle>{project ? "Edit project" : "Add project"}</SheetTitle>
        <SheetDescription>
          {project
            ? "Rename it or add repositories."
            : "Group the repositories behind one product."}
        </SheetDescription>
      </SheetHeader>

      <fieldset
        disabled={busy}
        className="min-h-0 min-w-0 flex-1 space-y-7 overflow-y-auto overscroll-contain px-4 pb-4"
      >
        <div className="space-y-2">
          <label htmlFor="project-name" className="text-sm font-medium">
            Project name
          </label>
          <Input
            ref={nameInput}
            id="project-name"
            value={name}
            aria-invalid={error?.field === "name"}
            aria-describedby={error?.field === "name" ? "project-error" : "project-folder"}
            onChange={(event) => {
              setName(event.target.value);

              if (error?.field === "name") setError(undefined);
            }}
            placeholder="For example, my product"
          />
          <p id="project-folder" className="flex min-w-0 gap-1 text-xs text-muted-foreground">
            <span className="shrink-0">Clones go to</span>
            {/* RTL ellipsis keeps the meaningful tail of long paths visible. */}
            <span dir="rtl" title={folder} className="truncate text-left font-mono">
              <bdi>{folder}</bdi>
            </span>
          </p>
        </div>

        <section aria-labelledby="repositories-heading" className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h3 id="repositories-heading" className="text-sm font-medium">
              {project ? "Add repositories" : "Repositories"}
            </h3>
            {drafts.length > 0 && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {drafts.length} selected
              </span>
            )}
          </div>

          {drafts.length > 0 ? (
            <ul aria-label="Selected repositories" className="divide-y rounded-lg border">
              {drafts.map((draft, index) => {
                const failed = error?.index === index;

                return (
                  <li
                    key={draft.key}
                    ref={(element) => {
                      rows.current[index] = element;
                    }}
                    tabIndex={failed ? -1 : undefined}
                    aria-invalid={failed || undefined}
                    aria-describedby={failed ? "project-error" : undefined}
                    data-failed={failed}
                    className="flex items-center gap-3 py-2 pr-1.5 pl-3 outline-none first:rounded-t-lg last:rounded-b-lg data-[failed=true]:bg-destructive/10 focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <RepositoryIcon repository={draft} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{draft.label}</p>
                      <p
                        dir="rtl"
                        className="truncate text-left font-mono text-xs text-muted-foreground"
                      >
                        <bdi>
                          {draft.source.type === "local"
                            ? draft.source.path
                            : `${folder}/${cloneFolderName(draft.source.url)}`}
                        </bdi>
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${draft.label}`}
                      onClick={() => toggle(draft)}
                    >
                      <IconCrossSmall aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm leading-6 text-muted-foreground">
              {project
                ? `${project.repositories.length === 1 ? "1 repository" : `${project.repositories.length} repositories`} already in this project. Pick more below.`
                : "Pick repositories below, or create an empty project and add them later."}
            </p>
          )}

          <RepositoryPicker selected={selected} attached={attached} onToggle={toggle} />
        </section>
      </fieldset>

      <SheetFooter>
        {error && (
          <p id="project-error" role="alert" className="text-sm leading-6 text-destructive">
            {error.message}
          </p>
        )}
        <Button
          type="submit"
          disabled={busy || (project !== undefined && !renamed && drafts.length === 0)}
          size="lg"
          className="w-full"
        >
          {busy && <IconLoader aria-hidden="true" className="motion-safe:animate-spin" />}
          {submitLabel}
        </Button>
        {busy && (
          <p role="status" className="text-center text-xs text-muted-foreground">
            {clones > 0
              ? `Cloning ${clones === 1 ? "1 repository" : `${clones} repositories`}…`
              : "Saving…"}
          </p>
        )}
      </SheetFooter>
    </form>
  );
}
