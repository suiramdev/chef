import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { IconBranchSimple } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranchSimple";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { useEffect, useRef, type ReactNode } from "react";

import { useRepositoryBranchesStore } from "../../../shared/model";

export type WorkspaceMode = "worktree" | "branch" | "checkout";

const workspaceModes: Record<WorkspaceMode, string> = {
  worktree: "New worktree",
  branch: "Existing branch",
  checkout: "Existing checkout",
};

const workspaceIcons: Record<WorkspaceMode, ReactNode> = {
  worktree: <IconBranch />,
  branch: <IconBranchSimple />,
  checkout: <IconFolder1 />,
};

const checkedOutReason = "Already checked out elsewhere. Use Existing checkout instead.";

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
    <div role="group" aria-label="Workspace options" className="flex flex-wrap items-center gap-1">
      <DropdownMenu>
        <ComposerControl
          render={<DropdownMenuTrigger />}
          icon={workspaceIcons[mode]}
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
              <DropdownMenuRadioItem value="branch" closeOnClick>
                {workspaceModes.branch}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="checkout" closeOnClick>
                {workspaceModes.checkout}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {mode !== "checkout" && targets.length > 0 && <ComposerControlSeparator />}
      {mode !== "checkout" &&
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

          const kind = existing ? "Branch" : "Base branch";
          const checkedOut = existing ? (listed?.checkedOut ?? []) : [];

          return (
            <Combobox
              key={`${mode}:${repository.id}`}
              items={
                listed
                  ? [
                      ...listed.branches.filter((item) => checkedOut.includes(item)),
                      ...listed.branches.filter((item) => !checkedOut.includes(item)),
                    ]
                  : []
              }
              value={chosen}
              disabled={disabled || !listed}
              onValueChange={(value: string | null) => {
                if (!value) return;
                if (existing) onExistingBranchChange(repository.id, value);
                else onBaseBranchChange(repository.id, value);
              }}
            >
              <ComposerControl
                render={<ComboboxTrigger />}
                disabled={disabled || !listed}
                aria-label={`${kind} for ${repository.name}: ${label}`}
                title={listed ? undefined : entry?.error}
              >
                {targets.length > 1 || !listed ? `${repository.name}: ${label}` : label}
              </ComposerControl>
              <ComboboxContent side="bottom" align="start" sideOffset={8} className="w-64">
                <ComboboxInput
                  showTrigger={false}
                  placeholder="Search branches"
                  aria-label={`Search ${existing ? "branches" : "base branches"} for ${repository.name}`}
                />
                <ComboboxEmpty>No branches match.</ComboboxEmpty>
                <ComboboxList>
                  {(branch: string) =>
                    checkedOut.includes(branch) ? (
                      <Tooltip key={branch}>
                        <TooltipTrigger render={<div />}>
                          <ComboboxItem value={branch} disabled aria-description={checkedOutReason}>
                            <span className="truncate font-mono text-xs">{branch}</span>
                            <span className="ml-auto shrink-0 text-xs">checked out</span>
                          </ComboboxItem>
                        </TooltipTrigger>
                        <TooltipContent side="right">{checkedOutReason}</TooltipContent>
                      </Tooltip>
                    ) : (
                      <ComboboxItem key={branch} value={branch}>
                        <span className="truncate font-mono text-xs">{branch}</span>
                      </ComboboxItem>
                    )
                  }
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
          );
        })}
    </div>
  );
}
