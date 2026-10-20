import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1";
import type { Project } from "@chef/domain";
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
import { useEffect, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";

export type WorkspaceMode = "worktree" | "checkout";

const workspaceModes: Record<WorkspaceMode, string> = {
  worktree: "New worktree",
  checkout: "Existing checkout",
};

type Branches =
  | {
      status: "ready";
      current: string | null;
      defaultBranch: string | null;
      branches: ReadonlyArray<string>;
    }
  | { status: "error"; message: string };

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
          const listed = branches[repository.id];
          const selected =
            baseBranches[repository.id] ??
            (listed?.status === "ready" ? listed.current : null) ??
            "detached HEAD";

          const label =
            listed === undefined
              ? "loading branches…"
              : listed.status === "error"
                ? "branches unavailable"
                : selected;

          return (
            <DropdownMenu key={repository.id}>
              <ComposerControl
                render={<DropdownMenuTrigger />}
                chevron={listed?.status === "ready"}
                disabled={disabled || listed?.status !== "ready"}
                aria-label={`Base branch for ${repository.name}: ${label}`}
                title={listed?.status === "error" ? listed.message : undefined}
              >
                {targets.length > 1 || listed?.status !== "ready"
                  ? `${repository.name}: ${label}`
                  : label}
              </ComposerControl>
              {listed?.status === "ready" && (
                <DropdownMenuContent
                  side="bottom"
                  align="start"
                  sideOffset={8}
                  className="max-h-72 w-64"
                >
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Start {repository.name} from</DropdownMenuLabel>
                    <DropdownMenuRadioGroup
                      value={selected}
                      onValueChange={(value: string) => onBaseBranchChange(repository.id, value)}
                    >
                      {listed.branches.map((branch) => (
                        <DropdownMenuRadioItem key={branch} value={branch} closeOnClick>
                          <span className="truncate font-mono text-xs">{branch}</span>
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              )}
            </DropdownMenu>
          );
        })}
    </div>
  );
}
