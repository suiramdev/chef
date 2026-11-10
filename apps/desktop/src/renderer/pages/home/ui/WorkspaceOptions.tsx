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
import { useEffect, useState, type ReactNode } from "react";

import { desktop, userMessage } from "../../../shared/api";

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

type Branches =
  | {
      status: "ready";
      current: string | null;
      defaultBranch: string | null;
      branches: ReadonlyArray<string>;
      checkedOut: ReadonlyArray<{ branch: string; path: string }>;
    }
  | { status: "error"; message: string };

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
  const [branches, setBranches] = useState<Readonly<Record<string, Branches>>>({});
  const projectId = project.id;
  const repositoryKey = project.repositories
    .map((repository) => `${repository.id}:${repository.baseBranch ?? ""}`)
    .join(",");

  useEffect(() => {
    let current = true;
    setBranches({});

    for (const repository of project.repositories) {
      const repositoryId = repository.id;

      void desktop.repositoryBranches(projectId, repositoryId).then(
        (listed) => {
          if (!current) return;
          setBranches((previous) => ({
            ...previous,
            [repositoryId]: { status: "ready", ...listed },
          }));

          const base = [repository.baseBranch, listed.defaultBranch].find(
            (branch) => branch !== null && listed.branches.includes(branch),
          );

          if (base) onBaseBranchChange(repositoryId, base);
        },
        (cause) => {
          if (current)
            setBranches((previous) => ({
              ...previous,
              [repositoryId]: { status: "error", message: userMessage(cause) },
            }));
        },
      );
    }

    return () => {
      current = false;
    };
  }, [projectId, repositoryKey]);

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
          const listed = branches[repository.id];
          const existing = mode === "branch";
          const chosen = (existing ? existingBranches : baseBranches)[repository.id] ?? null;
          const selected =
            chosen ??
            (existing
              ? "choose a branch"
              : ((listed?.status === "ready" ? listed.current : null) ?? "detached HEAD"));

          const label =
            listed === undefined
              ? "loading branches…"
              : listed.status === "error"
                ? "branches unavailable"
                : selected;

          const kind = existing ? "Branch" : "Base branch";

          return (
            <Combobox
              key={`${mode}:${repository.id}`}
              items={listed?.status === "ready" ? listed.branches : []}
              value={chosen}
              disabled={disabled || listed?.status !== "ready"}
              onValueChange={(value: string | null) => {
                if (!value) return;
                if (existing) onExistingBranchChange(repository.id, value);
                else onBaseBranchChange(repository.id, value);
              }}
            >
              <ComposerControl
                render={<ComboboxTrigger />}
                disabled={disabled || listed?.status !== "ready"}
                aria-label={`${kind} for ${repository.name}: ${label}`}
                title={listed?.status === "error" ? listed.message : undefined}
              >
                {targets.length > 1 || listed?.status !== "ready"
                  ? `${repository.name}: ${label}`
                  : label}
              </ComposerControl>
              <ComboboxContent side="bottom" align="start" sideOffset={8} className="w-64">
                <ComboboxInput
                  showTrigger={false}
                  placeholder="Search branches"
                  aria-label={`Search ${existing ? "branches" : "base branches"} for ${repository.name}`}
                />
                <ComboboxEmpty>No branches match.</ComboboxEmpty>
                <ComboboxList>
                  {(branch: string) => {
                    const owner = existing
                      ? listed?.status === "ready"
                        ? listed.checkedOut.find((item) => item.branch === branch)
                        : undefined
                      : undefined;

                    if (!owner)
                      return (
                        <ComboboxItem key={branch} value={branch}>
                          <span className="truncate font-mono text-xs">{branch}</span>
                        </ComboboxItem>
                      );

                    const reason = `Already checked out at ${owner.path}. Use “Existing checkout” to work on it there.`;

                    return (
                      <Tooltip key={branch}>
                        <TooltipTrigger render={<div />}>
                          <ComboboxItem value={branch} disabled aria-description={reason}>
                            <span className="truncate font-mono text-xs">{branch}</span>
                            <span className="ml-auto shrink-0 text-xs">checked out</span>
                          </ComboboxItem>
                        </TooltipTrigger>
                        <TooltipContent side="right">
                          <span>
                            Already checked out at{" "}
                            <span className="font-mono break-all">{owner.path}</span>. Use “Existing
                            checkout” to work on it there.
                          </span>
                        </TooltipContent>
                      </Tooltip>
                    );
                  }}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
          );
        })}
    </div>
  );
}
