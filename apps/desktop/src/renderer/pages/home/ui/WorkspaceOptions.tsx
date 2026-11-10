import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1";
import type { Project } from "@chef/domain";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@chef/ui/components/combobox";
import { ComposerControl, ComposerControlSeparator } from "@chef/ui/components/composer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { useEffect, useRef } from "react";

import { useRepositoryBranchesStore } from "../../../shared/model";

export type WorkspaceMode = "worktree" | "checkout";

const workspaceModes: Record<WorkspaceMode, string> = {
  worktree: "New worktree",
  checkout: "Existing checkout",
};

export function WorkspaceOptions({
  project,
  repositoryIds,
  mode,
  onModeChange,
  baseBranches,
  onBaseBranchChange,
  disabled,
}: {
  project: Project;
  repositoryIds: ReadonlyArray<string>;
  mode: WorkspaceMode;
  onModeChange(mode: WorkspaceMode): void;
  baseBranches: Readonly<Record<string, string>>;
  onBaseBranchChange(repositoryId: string, branch: string): void;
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
    <div role="group" aria-label="Workspace options" className="flex flex-wrap items-center gap-1">
      <DropdownMenu>
        <ComposerControl
          render={<DropdownMenuTrigger />}
          icon={mode === "worktree" ? <IconBranch /> : <IconFolder1 />}
          chevron
          disabled={disabled}
          aria-label={`Workspace: ${workspaceModes[mode]}`}
        >
          {workspaceModes[mode]}
        </ComposerControl>
        <DropdownMenuContent side="bottom" align="start" sideOffset={8} className="w-48">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Workspace</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={mode}
              onValueChange={(value: WorkspaceMode) => onModeChange(value)}
            >
              <DropdownMenuRadioItem value="worktree" closeOnClick>
                {workspaceModes.worktree}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="checkout" closeOnClick>
                {workspaceModes.checkout}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {mode === "worktree" && targets.length > 0 && <ComposerControlSeparator />}
      {mode === "worktree" &&
        targets.map((repository) => {
          const entry = repositories[repository.id];
          const listed = entry?.listed;
          const selected = baseBranches[repository.id] ?? listed?.current ?? "detached HEAD";
          const label = listed
            ? selected
            : entry?.error !== undefined
              ? "branches unavailable"
              : "loading branches…";

          return (
            <Combobox
              key={repository.id}
              items={listed?.branches ?? []}
              value={baseBranches[repository.id] ?? null}
              disabled={disabled || !listed}
              onValueChange={(value: string | null) => {
                if (value) onBaseBranchChange(repository.id, value);
              }}
            >
              <ComposerControl
                render={<ComboboxTrigger />}
                disabled={disabled || !listed}
                aria-label={`Base branch for ${repository.name}: ${label}`}
                title={listed ? undefined : entry?.error}
              >
                {targets.length > 1 || !listed ? `${repository.name}: ${label}` : label}
              </ComposerControl>
              <ComboboxContent side="bottom" align="start" sideOffset={8} className="w-64">
                <ComboboxInput
                  showTrigger={false}
                  placeholder="Search branches"
                  aria-label={`Search base branches for ${repository.name}`}
                />
                <ComboboxEmpty>No branches match.</ComboboxEmpty>
                <ComboboxList>
                  {(branch: string) => (
                    <ComboboxItem key={branch} value={branch}>
                      <span className="truncate font-mono text-xs">{branch}</span>
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
          );
        })}
    </div>
  );
}
