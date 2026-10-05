import type { ChangedFile, Project, Thread, WorkspaceFileDiff } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { useEffect, useId, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { FileDiffEditor } from "./FileDiffEditor";

const statusLabels: Record<ChangedFile["status"], string> = {
  added: "Added",
  modified: "Modified",
  deleted: "Deleted",
  renamed: "Renamed",
  copied: "Copied",
  untracked: "Untracked",
  conflicted: "Conflicted",
};

export function ThreadChanges({ thread, project }: { thread: Thread; project: Project }) {
  const id = useId();
  const [selectedRepositoryId, setSelectedRepositoryId] = useState<string | null>(null);
  const repositoryId =
    thread.workspaces.length === 1
      ? thread.workspaces[0]?.repositoryId
      : thread.workspaces.find((workspace) => workspace.repositoryId === selectedRepositoryId)
          ?.repositoryId;

  return (
    <section aria-label="Git changes" className="min-w-0 space-y-3">
      <h2 className="text-base font-semibold">Git changes</h2>
      {thread.workspaces.length > 1 && (
        <div className="space-y-2">
          <label htmlFor={`${id}-changes-repository`} className="text-sm font-medium">
            Changes repository
          </label>
          <Select
            value={repositoryId ?? null}
            onValueChange={setSelectedRepositoryId}
            items={thread.workspaces.map((workspace) => ({
              value: workspace.repositoryId,
              label:
                project.repositories.find((repository) => repository.id === workspace.repositoryId)
                  ?.name ?? workspace.repositoryId,
            }))}
          >
            <SelectTrigger id={`${id}-changes-repository`}>
              <SelectValue placeholder="Choose a workspace" />
            </SelectTrigger>
            <SelectContent>
              {thread.workspaces.map((workspace) => (
                <SelectItem key={workspace.repositoryId} value={workspace.repositoryId}>
                  {project.repositories.find(
                    (repository) => repository.id === workspace.repositoryId,
                  )?.name ?? workspace.repositoryId}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {repositoryId ? (
        <WorkspaceChangesView
          key={`${thread.id}:${repositoryId}`}
          threadId={thread.id}
          repositoryId={repositoryId}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {thread.workspaces.length === 0
            ? "This thread has no prepared workspace. Git changes need a Repository workspace."
            : "Choose a workspace to review its changes."}
        </p>
      )}
    </section>
  );
}

function WorkspaceChangesView({
  threadId,
  repositoryId,
}: {
  threadId: string;
  repositoryId: string;
}) {
  const [refresh, setRefresh] = useState(0);
  const [selection, setSelection] = useState<ChangedFile | null>(null);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "ready"; files: ReadonlyArray<ChangedFile> }
    | { status: "error"; message: string }
  >({ status: "loading" });

  useEffect(() => {
    let current = true;
    setState({ status: "loading" });
    setSelection(null);
    void desktop.workspaceChanges(threadId, repositoryId).then(
      (changes) => {
        if (current) setState({ status: "ready", files: changes.files });
      },
      (cause) => {
        if (current) setState({ status: "error", message: userMessage(cause) });
      },
    );

    return () => {
      current = false;
    };
  }, [threadId, repositoryId, refresh]);

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Refresh to reread edits made in Chef or another editor.
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={state.status === "loading"}
          onClick={() => {
            setSelection(null);
            setRefresh((value) => value + 1);
          }}
        >
          Refresh changes
        </Button>
      </div>
      {state.status === "loading" && (
        <p role="status" className="text-sm text-muted-foreground">
          Reading Git changes…
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      )}
      {state.status === "ready" &&
        (state.files.length === 0 ? (
          <p className="text-sm text-muted-foreground">No changes in this workspace.</p>
        ) : (
          <ul aria-label="Changed files" className="space-y-2">
            {state.files.map((file) => (
              <li
                key={`${file.staged}:${file.path}`}
                className="flex min-w-0 flex-wrap items-center gap-2"
              >
                <Button
                  type="button"
                  aria-label={`${file.path} — ${file.staged ? "Staged" : "Working tree"}`}
                  aria-pressed={selection?.path === file.path && selection.staged === file.staged}
                  variant={
                    selection?.path === file.path && selection.staged === file.staged
                      ? "secondary"
                      : "outline"
                  }
                  onClick={() => setSelection(file)}
                >
                  <span className="break-all">{file.path}</span>
                </Button>
                <Badge variant="outline">{statusLabels[file.status]}</Badge>
                <span className="text-xs text-muted-foreground">
                  {file.staged ? "Staged" : "Working tree"}
                </span>
              </li>
            ))}
          </ul>
        ))}
      {selection && (
        <SelectedFileDiff
          key={`${selection.staged}:${selection.path}`}
          threadId={threadId}
          repositoryId={repositoryId}
          file={selection}
        />
      )}
    </div>
  );
}

function SelectedFileDiff({
  threadId,
  repositoryId,
  file,
}: {
  threadId: string;
  repositoryId: string;
  file: ChangedFile;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "ready"; diff: WorkspaceFileDiff }
    | { status: "error"; message: string }
  >({ status: "loading" });

  useEffect(() => {
    let current = true;
    void desktop.workspaceFileDiff(threadId, repositoryId, file.path, file.staged).then(
      (diff) => {
        if (current) setState({ status: "ready", diff });
      },
      (cause) => {
        if (current) setState({ status: "error", message: userMessage(cause) });
      },
    );

    return () => {
      current = false;
    };
  }, [threadId, repositoryId, file.path, file.staged]);

  return (
    <section aria-label="File diff" className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold break-all">{file.path}</h3>
      <p className="text-xs text-muted-foreground">
        {file.staged ? "Staged changes: HEAD → index" : "Working tree changes: index → file"}
      </p>
      {state.status === "loading" && (
        <p role="status" className="text-sm text-muted-foreground">
          Reading file diff…
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      )}
      {state.status === "ready" &&
        (state.diff.original === null || state.diff.modified === null ? (
          <p className="text-sm text-muted-foreground">
            This file contains binary or non-UTF-8 data. Review it in your local editor.
          </p>
        ) : (
          <FileDiffEditor
            path={file.path}
            original={state.diff.original}
            modified={state.diff.modified}
          />
        ))}
    </section>
  );
}
