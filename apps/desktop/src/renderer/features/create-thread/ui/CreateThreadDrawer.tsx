import { IconLoader } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLoader";
import type { RequestField } from "@chef/protocol";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@chef/ui/components/sheet";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";

import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";

export function CreateThreadDrawer({
  projectId,
  trigger,
}: {
  projectId?: string;
  trigger: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  const current = useRef({ open: false, session: 0 });
  useEffect(
    () => () => {
      current.current.open = false;
    },
    [],
  );

  function close() {
    current.current.open = false;
    setOpen(false);
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        const nextSession = current.current.session + 1;
        current.current = { open: next, session: nextSession };
        setSession(nextSession);
        setOpen(next);
      }}
    >
      <SheetTrigger render={trigger} />
      <SheetContent
        side="right"
        closeLabel="Close"
        className="data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
      >
        <ThreadForm
          key={session}
          initialProjectId={projectId}
          isCurrent={() => current.current.open && current.current.session === session}
          onDone={close}
        />
      </SheetContent>
    </Sheet>
  );
}

function ThreadForm({
  initialProjectId,
  isCurrent,
  onDone,
}: {
  initialProjectId?: string;
  isCurrent(): boolean;
  onDone(): void;
}) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const id = useId();
  const projects = view.status === "ready" ? view.snapshot.projects : [];
  const [projectId, setProjectId] = useState<string | null>(initialProjectId ?? null);
  const [repositoryId, setRepositoryId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [branch, setBranch] = useState("");
  const [mode, setMode] = useState<"worktree" | "checkout">("worktree");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field?: RequestField | "project" }>();
  const project = projects.find((item) => item.id === projectId);
  const repository = project?.repositories.find((item) => item.id === repositoryId);
  const fields = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (error?.field) fields.current[error.field]?.focus();
  }, [error]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy) return;
    if (!project) return setError({ message: "Choose a project.", field: "project" });
    if (!repository) return setError({ message: "Choose a repository.", field: "repository" });
    if (!name.trim()) return setError({ message: "Give this thread a name.", field: "name" });
    if (mode === "worktree" && !branch.trim())
      return setError({ message: "Give the new branch a name.", field: "branch" });

    setBusy(true);
    setError(undefined);

    try {
      const response = await desktop.createThread({
        type: "create-thread",
        projectId: project.id,
        repositoryId: repository.id,
        name,
        ...(mode === "worktree" ? { mode, branch } : { mode }),
      });

      if (!isCurrent()) return;
      onDone();
      await navigate({ to: "/threads/$threadId", params: { threadId: response.threadId } });
    } catch (failure) {
      if (isCurrent())
        setError({
          message: userMessage(failure),
          field: failure instanceof RequestError ? failure.field : undefined,
        });
    } finally {
      if (isCurrent()) setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
      <SheetHeader>
        <SheetTitle>New thread</SheetTitle>
        <SheetDescription>
          Choose a separate worktree or open the repository’s existing checkout.
        </SheetDescription>
      </SheetHeader>
      <fieldset
        disabled={busy}
        className="min-h-0 min-w-0 flex-1 space-y-7 overflow-y-auto overscroll-contain px-4 pb-4"
      >
        {view.status !== "ready" ? (
          <p role="status">Waiting for the local service…</p>
        ) : projects.length === 0 ? (
          <div className="space-y-3">
            <p>Create a project and add a repository before starting a thread.</p>
            <Button variant="outline" render={<Link to="/settings/projects" onClick={onDone} />}>
              Manage projects
            </Button>
          </div>
        ) : (
          <>
            <div className="space-y-2">
              <label htmlFor={`${id}-project`} className="text-sm font-medium">
                Project
              </label>
              <Select
                items={projects.map((item) => ({ value: item.id, label: item.name }))}
                value={projectId}
                onValueChange={(value) => {
                  setProjectId(value);
                  setRepositoryId(null);
                  setError(undefined);
                }}
                disabled={busy}
              >
                <SelectTrigger
                  id={`${id}-project`}
                  ref={(element) => {
                    fields.current.project = element;
                  }}
                  className="w-full"
                  aria-invalid={error?.field === "project"}
                  aria-describedby={error?.field === "project" ? `${id}-error` : undefined}
                >
                  <SelectValue placeholder="Choose a project" />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {project && project.repositories.length === 0 ? (
              <div className="space-y-3">
                <p>This project has no repositories. Add one before creating a thread.</p>
                <Button
                  variant="outline"
                  render={
                    <Link
                      to="/settings/projects/$projectId"
                      params={{ projectId: project.id }}
                      onClick={onDone}
                    />
                  }
                >
                  Manage repositories
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <label htmlFor={`${id}-repository`} className="text-sm font-medium">
                  Repository
                </label>
                <Select
                  items={(project?.repositories ?? []).map((item) => ({
                    value: item.id,
                    label: item.name,
                  }))}
                  value={repositoryId}
                  onValueChange={(value) => {
                    setRepositoryId(value);
                    setError(undefined);
                  }}
                  disabled={busy || !project}
                >
                  <SelectTrigger
                    id={`${id}-repository`}
                    ref={(element) => {
                      fields.current.repository = element;
                    }}
                    className="w-full"
                    aria-invalid={error?.field === "repository"}
                    aria-describedby={error?.field === "repository" ? `${id}-error` : undefined}
                  >
                    <SelectValue placeholder="Choose a repository" />
                  </SelectTrigger>
                  <SelectContent>
                    {project?.repositories.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {repository && (
                  <p className="text-xs break-all text-muted-foreground">
                    {repository.repositoryPath}
                  </p>
                )}
              </div>
            )}
            <div className="space-y-2">
              <label htmlFor={`${id}-mode`} className="text-sm font-medium">
                Workspace
              </label>
              <Select
                items={[
                  { value: "worktree", label: "New worktree" },
                  { value: "checkout", label: "Existing checkout" },
                ]}
                value={mode}
                onValueChange={(value) => {
                  if (value === "worktree" || value === "checkout") {
                    setMode(value);
                    setError(undefined);
                  }
                }}
              >
                <SelectTrigger id={`${id}-mode`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="worktree">New worktree</SelectItem>
                  <SelectItem value="checkout">Existing checkout</SelectItem>
                </SelectContent>
              </Select>
              {mode === "checkout" && (
                <p className="text-xs text-muted-foreground">
                  Use this checkout as it is, including uncommitted changes. No branch or worktree
                  is created. If it is already open in this project, its thread is reused.
                </p>
              )}
            </div>
            <div className="space-y-2">
              <label htmlFor={`${id}-name`} className="text-sm font-medium">
                Thread name
              </label>
              <Input
                id={`${id}-name`}
                name="thread-name"
                type="text"
                autoComplete="off"
                ref={(element) => {
                  fields.current.name = element;
                }}
                value={name}
                onChange={(event) => setName(event.target.value)}
                aria-invalid={error?.field === "name"}
                aria-describedby={error?.field === "name" ? `${id}-error` : undefined}
              />
            </div>
            {mode === "worktree" && (
              <div className="space-y-2">
                <label htmlFor={`${id}-branch`} className="text-sm font-medium">
                  Branch name
                </label>
                <Input
                  id={`${id}-branch`}
                  name="branch"
                  type="text"
                  autoComplete="off"
                  ref={(element) => {
                    fields.current.branch = element;
                  }}
                  value={branch}
                  onChange={(event) => setBranch(event.target.value)}
                  aria-invalid={error?.field === "branch"}
                  aria-describedby={error?.field === "branch" ? `${id}-error` : `${id}-branch-help`}
                />
                <p id={`${id}-branch-help`} className="text-xs text-muted-foreground">
                  A new branch from the repository’s current HEAD. Existing branches are not reused.
                </p>
              </div>
            )}
          </>
        )}
      </fieldset>
      <SheetFooter>
        {error && (
          <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
            {error.message}
          </p>
        )}
        <Button
          type="submit"
          disabled={
            busy ||
            view.status !== "ready" ||
            projects.length === 0 ||
            (project !== undefined && project.repositories.length === 0)
          }
        >
          {busy && <IconLoader aria-hidden="true" className="motion-safe:animate-spin" />}Create
          thread
        </Button>
        <p role="status" className="text-center text-xs text-muted-foreground">
          {busy
            ? mode === "checkout"
              ? "Opening existing checkout…"
              : "Creating branch and worktree…"
            : ""}
        </p>
      </SheetFooter>
    </form>
  );
}
