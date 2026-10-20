import type { Repository } from "@chef/domain";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { useEffect, useId, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";

const GIT_DEFAULT = "git-default";

type Branches =
  | { status: "loading" }
  | { status: "ready"; defaultBranch: string | null; branches: ReadonlyArray<string> }
  | { status: "error"; message: string };

export function BaseBranchSetting({
  projectId,
  repository,
}: {
  projectId: string;
  repository: Repository;
}) {
  const id = useId();
  const [branches, setBranches] = useState<Branches>({ status: "loading" });
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    let current = true;
    setBranches({ status: "loading" });

    void desktop.repositoryBranches(projectId, repository.id).then(
      (listed) => {
        if (current) setBranches({ status: "ready", ...listed });
      },
      (cause) => {
        if (current) setBranches({ status: "error", message: userMessage(cause) });
      },
    );

    return () => {
      current = false;
    };
  }, [projectId, repository.id, repository.repositoryPath]);

  const listed = branches.status === "ready" ? branches.branches : [];
  const gitDefault = branches.status === "ready" ? branches.defaultBranch : null;
  const items = [
    { value: GIT_DEFAULT, label: gitDefault ? `Git default (${gitDefault})` : "Git default" },
    ...listed.map((branch) => ({ value: branch, label: branch })),
    ...(repository.baseBranch && !listed.includes(repository.baseBranch)
      ? [{ value: repository.baseBranch, label: `${repository.baseBranch} (missing)` }]
      : []),
  ];

  async function change(value: string | null) {
    const branch = value === null || value === GIT_DEFAULT ? null : value;

    if (branch === repository.baseBranch || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(undefined);

    try {
      await desktop.request({
        type: "set-repository-base-branch",
        projectId,
        repositoryId: repository.id,
        branch,
      });
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const description =
    branches.status === "error"
      ? branches.message
      : "New worktrees start from it, and pull requests target it.";

  return (
    <div className="px-4 pb-3 pl-15">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor={`${id}-branch`} className="block text-sm">
            Base branch
          </label>
          <div id={`${id}-description`} className="text-xs text-muted-foreground">
            {description}
          </div>
        </div>
        <Select
          items={items}
          value={repository.baseBranch ?? GIT_DEFAULT}
          disabled={saving || branches.status !== "ready"}
          onValueChange={(value: string | null) => void change(value)}
        >
          <SelectTrigger
            id={`${id}-branch`}
            className="w-56 shrink-0"
            aria-describedby={`${id}-description`}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
