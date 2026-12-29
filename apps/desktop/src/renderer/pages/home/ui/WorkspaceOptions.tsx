import type { Project } from "@chef/domain";
import { useEffect, useRef } from "react";

import { useRepositoryBranchesStore } from "../../../shared/model";
import { BranchPickerView, type WorkspaceMode, WorkspaceOptionsView } from "./WorkspaceOptionsView";

export function WorkspaceOptions({
  project,
  repositoryIds,
  mode,
  onModeChange,
  baseBranches,
  onBaseBranchChange,
  existingBranches,
  onExistingBranchChange,
  disabled,
}: {
  project: Project;
  repositoryIds: ReadonlyArray<string>;
  mode: WorkspaceMode;
  onModeChange(mode: WorkspaceMode): void;
  baseBranches: Readonly<Record<string, string>>;
  onBaseBranchChange(repositoryId: string, branch: string): void;
  existingBranches: Readonly<Record<string, string>>;
  onExistingBranchChange(repositoryId: string, branch: string): void;
  disabled: boolean;
}) {
  const repositories = useRepositoryBranchesStore((state) => state.repositories);
  const load = useRepositoryBranchesStore((state) => state.load);
  const appliedBase = useRef(new Map<string, string>());
  const projectId = project.id;
  const repositoryKey = project.repositories
    .map((repository) => `${repository.id}:${repository.repositoryPath}`)
    .join(",");

  useEffect(() => {
    for (const repository of project.repositories) load(projectId, repository);
  }, [projectId, repositoryKey]);

  // SAFETY: a revalidated listing keeps the base the user picked; the default is reapplied only when none is chosen, the choice left the listing, or the Project's base branch changed.
  useEffect(() => {
    for (const repository of project.repositories) {
      const listed = repositories[repository.id]?.listed;

      if (!listed) continue;
      const configured = repository.baseBranch ?? "";
      const chosen = baseBranches[repository.id];

      if (
        appliedBase.current.get(repository.id) === configured &&
        chosen !== undefined &&
        listed.branches.includes(chosen)
      )
        continue;

      const base = [repository.baseBranch, listed.defaultBranch].find(
        (branch) => branch !== null && listed.branches.includes(branch),
      );

      if (!base) continue;
      appliedBase.current.set(repository.id, configured);

      if (base !== chosen) onBaseBranchChange(repository.id, base);
    }
  }, [repositories, project.repositories, baseBranches]);

  const targets = project.repositories.filter((repository) =>
    repositoryIds.includes(repository.id),
  );

  return (
    <WorkspaceOptionsView mode={mode} onModeChange={onModeChange} disabled={disabled}>
      {mode !== "checkout" &&
        targets.length > 0 &&
        targets.map((repository) => {
          const entry = repositories[repository.id];
          const listed = entry?.listed;
          const existing = mode === "branch";
          const chosen = (existing ? existingBranches : baseBranches)[repository.id] ?? null;
          const selected =
            chosen ?? (existing ? "choose a branch" : (listed?.current ?? "detached HEAD"));

          const label = listed
            ? selected
            : entry?.error !== undefined
              ? "branches unavailable"
              : "loading branches…";

          return (
            <BranchPickerView
              key={`${mode}:${repository.id}`}
              repository={repository.name}
              existing={existing}
              label={label}
              named={targets.length > 1}
              branches={listed?.branches}
              checkedOut={existing ? (listed?.checkedOut ?? []) : []}
              value={chosen}
              disabled={disabled}
              error={entry?.error}
              onValueChange={(branch) => {
                if (existing) onExistingBranchChange(repository.id, branch);
                else onBaseBranchChange(repository.id, branch);
              }}
            />
          );
        })}
    </WorkspaceOptionsView>
  );
}
