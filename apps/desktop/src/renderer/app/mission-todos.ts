import type { Mission, PullRequest, WorkspaceChanges, WorkspacePullRequest } from "@chef/domain";

import { forgeCopy } from "../shared/lib/forge-copy";
import { plural } from "../shared/lib/plural";

export type TodoKind = "failed" | "attention" | "waiting" | "ready" | "merged" | "closed";

export type Todo = { kind: TodoKind; label: string; detail?: string };

export type Workspace = {
  repository: string;
  workspace: Mission["workspaces"][number];
  pullRequest: WorkspacePullRequest | undefined;
  changes: WorkspaceChanges | undefined;
};

const order: Record<TodoKind, number> = {
  failed: 0,
  attention: 1,
  waiting: 2,
  ready: 3,
  merged: 4,
  closed: 5,
};

function found({ pullRequest }: Workspace): PullRequest | undefined {
  return pullRequest?.result.status === "found" ? pullRequest.result.pullRequest : undefined;
}

function workspaceTodos(entry: Workspace): ReadonlyArray<Todo> {
  const request = found(entry);
  const sigil = forgeCopy(entry.pullRequest?.provider ?? null).sigil;
  const number = request ? `${sigil}${request.number}` : undefined;

  if (request?.state === "merged")
    return [{ kind: "merged", label: `Merged into ${request.baseBranch}`, detail: number }];

  if (request?.state === "closed")
    return [{ kind: "closed", label: "Closed without merging", detail: number }];

  const branch = entry.changes?.branch;
  const files = entry.changes?.files.length ?? 0;
  const unpublished =
    branch !== undefined && !branch.upstream && !request && entry.workspace.branch;

  const todos: Todo[] = [];

  if (files > 0)
    todos.push({
      kind: "attention",
      label: `${unpublished ? "Commit and publish" : "Commit"} ${plural(files, "file")}`,
    });
  else if (unpublished) todos.push({ kind: "attention", label: "Publish the branch" });

  if (branch && branch.upstream && branch.ahead > 0)
    todos.push({ kind: "attention", label: `Push ${plural(branch.ahead, "commit")}` });

  if (!request) return todos;

  const failing = request.checks.filter((check) => check.state === "failure");
  const pending = request.checks.some((check) => check.state === "pending");

  if (request.mergeable === "conflicting")
    todos.push({ kind: "failed", label: `Resolve conflicts with ${request.baseBranch}` });

  if (failing.length > 0)
    todos.push({
      kind: "failed",
      label: `Fix ${failing[0]!.name}`,
      detail: failing.length > 1 ? `+${failing.length - 1} failing` : undefined,
    });

  if (request.review === "changes-requested")
    todos.push({ kind: "failed", label: "Address requested changes", detail: number });

  if (todos.length > 0) return todos;
  if (pending) return [{ kind: "waiting", label: "Checks running", detail: number }];
  if (request.review === "review-required")
    return [{ kind: "waiting", label: "Waiting on review", detail: number }];

  return [{ kind: "ready", label: "Ready to merge", detail: number }];
}

export function missionTodos(workspaces: ReadonlyArray<Workspace>): ReadonlyArray<Todo> {
  const several = workspaces.length > 1;

  return workspaces
    .flatMap((entry) =>
      workspaceTodos(entry).map((todo) => (several ? { ...todo, detail: entry.repository } : todo)),
    )
    .toSorted((left, right) => order[left.kind] - order[right.kind]);
}

export function missionMeta(
  mission: Pick<Mission, "mode">,
  workspaces: ReadonlyArray<Workspace>,
): string {
  const requests = workspaces.flatMap((entry) => {
    const request = found(entry);

    if (!request || request.state === "merged" || request.state === "closed") return [];
    const sigil = forgeCopy(entry.pullRequest?.provider ?? null).sigil;
    const checks = request.checks.filter((check) => check.state !== "skipped");
    const passed =
      checks.length > 0 && checks.every((check) => check.state === "success")
        ? `${plural(checks.length, "check")} passed`
        : undefined;

    const review =
      request.review === "approved"
        ? "approved"
        : request.review === "review-required"
          ? "review required"
          : undefined;

    return [
      [`${sigil}${request.number}`, request.state === "draft" ? "draft" : undefined, review, passed]
        .filter(Boolean)
        .join(" "),
    ];
  });

  const location =
    workspaces.length === 0
      ? undefined
      : mission.mode === "checkout"
        ? "Checked out locally"
        : workspaces.length > 1
          ? "Chef worktrees"
          : "Chef worktree";

  return [...requests, location].filter(Boolean).join(" · ");
}
