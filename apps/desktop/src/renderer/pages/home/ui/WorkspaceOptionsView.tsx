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
import { IconGitBranch } from "@pixilui/icons/react/git-branch";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import type { ReactNode } from "react";

export type WorkspaceMode = "worktree" | "branch" | "checkout";

const workspaceModes: Record<WorkspaceMode, string> = {
  worktree: "New worktree",
  branch: "Existing branch",
  checkout: "Existing checkout",
};

const workspaceIcons: Record<WorkspaceMode, ReactNode> = {
  worktree: <IconGitBranch />,
  branch: <IconGitBranch />,
  checkout: <IconKnowledge />,
};

const checkedOutReason = "Already checked out elsewhere. Use Existing checkout instead.";

export function BranchPickerView({
  repository,
  existing,
  label,
  named,
  branches,
  checkedOut,
  value,
  disabled,
  error,
  onValueChange,
}: {
  repository: string;
  existing: boolean;
  label: string;
  named: boolean;
  branches: ReadonlyArray<string> | undefined;
  checkedOut: ReadonlyArray<string>;
  value: string | null;
  disabled: boolean;
  error: string | undefined;
  onValueChange(branch: string): void;
}) {
  const kind = existing ? "Branch" : "Base branch";

  return (
    <Combobox
      items={
        branches
          ? [
              ...branches.filter((item) => checkedOut.includes(item)),
              ...branches.filter((item) => !checkedOut.includes(item)),
            ]
          : []
      }
      value={value}
      disabled={disabled || !branches}
      onValueChange={(next: string | null) => {
        if (next) onValueChange(next);
      }}
    >
      <ComposerControl
        render={<ComboboxTrigger />}
        disabled={disabled || !branches}
        aria-label={`${kind} for ${repository}: ${label}`}
        title={branches ? undefined : error}
      >
        {named || !branches ? `${repository}: ${label}` : label}
      </ComposerControl>
      <ComboboxContent side="bottom" align="start" sideOffset={8} className="w-64">
        <ComboboxInput
          showTrigger={false}
          placeholder="Search branches"
          aria-label={`Search ${existing ? "branches" : "base branches"} for ${repository}`}
        />
        <ComboboxEmpty>No branches match.</ComboboxEmpty>
        <ComboboxList>
          {(branch: string) =>
            checkedOut.includes(branch) ? (
              <Tooltip key={branch}>
                <TooltipTrigger render={<div />}>
                  <ComboboxItem value={branch} disabled aria-description={checkedOutReason}>
                    <span className="truncate font-mono text-caption">{branch}</span>
                    <span className="ml-auto shrink-0 text-caption">checked out</span>
                  </ComboboxItem>
                </TooltipTrigger>
                <TooltipContent side="right">{checkedOutReason}</TooltipContent>
              </Tooltip>
            ) : (
              <ComboboxItem key={branch} value={branch}>
                <span className="truncate font-mono text-caption">{branch}</span>
              </ComboboxItem>
            )
          }
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

export function WorkspaceOptionsView({
  mode,
  onModeChange,
  disabled,
  children,
}: {
  mode: WorkspaceMode;
  onModeChange(mode: WorkspaceMode): void;
  disabled: boolean;
  children?: ReactNode;
}) {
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
      {children && <ComposerControlSeparator />}
      {children}
    </div>
  );
}
