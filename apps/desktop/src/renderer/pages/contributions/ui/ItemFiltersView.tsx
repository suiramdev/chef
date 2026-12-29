import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import type { ComponentProps, ReactNode } from "react";

import { ForgeLogo, LabelDot } from "./item-parts";

const allRepositories = "all";

function FilterMenu({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="sm" aria-label={`${label}: ${value}`} />}
      >
        <span className="max-w-40 truncate">{value}</span>
        <IconDisclosure aria-hidden="true" data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RepositoryOptionView({
  value,
  name,
  provider,
}: Pick<ComponentProps<typeof ForgeLogo>, "provider"> & { value: string; name: string }) {
  return (
    <DropdownMenuRadioItem value={value} closeOnClick>
      <ForgeLogo provider={provider} />
      {name}
    </DropdownMenuRadioItem>
  );
}

export function LabelOptionView({
  name,
  color,
  checked,
  onCheckedChange,
}: {
  name: string;
  color: string;
  checked: boolean;
  onCheckedChange(checked: boolean): void;
}) {
  return (
    <DropdownMenuCheckboxItem checked={checked} onCheckedChange={onCheckedChange}>
      <LabelDot color={color} />
      {name}
    </DropdownMenuCheckboxItem>
  );
}

export function ItemFiltersView({
  involving,
  state,
  repository,
  repositoryName,
  repositoryOptions,
  chosenLabels,
  labelOptions,
  onInvolvingChange,
  onStateChange,
  onRepositoryChange,
  onLabelsClear,
}: {
  involving: boolean;
  state: "open" | "closed";
  repository: string | null;
  repositoryName?: string;
  repositoryOptions?: ReactNode;
  chosenLabels: ReadonlyArray<string>;
  labelOptions?: ReactNode;
  onInvolvingChange(involving: boolean): void;
  onStateChange(state: "open" | "closed"): void;
  onRepositoryChange(repository: string): void;
  onLabelsClear(): void;
}) {
  const [onlyLabel] = chosenLabels;

  return (
    <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-1">
      <FilterMenu label="Who" value={involving ? "Involving me" : "Everyone"}>
        <DropdownMenuRadioGroup
          value={involving ? "me" : "everyone"}
          onValueChange={(value) => onInvolvingChange(value === "me")}
        >
          <DropdownMenuRadioItem value="me" closeOnClick>
            Involving me
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="everyone" closeOnClick>
            Everyone
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </FilterMenu>
      <FilterMenu label="State" value={state === "open" ? "Open" : "Closed"}>
        <DropdownMenuRadioGroup
          value={state}
          onValueChange={(value) => onStateChange(value === "closed" ? "closed" : "open")}
        >
          <DropdownMenuRadioItem value="open" closeOnClick>
            Open
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="closed" closeOnClick>
            Closed
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </FilterMenu>
      <FilterMenu label="Repository" value={repositoryName ?? "All repositories"}>
        <DropdownMenuRadioGroup
          value={repository ?? allRepositories}
          onValueChange={onRepositoryChange}
        >
          <DropdownMenuRadioItem value={allRepositories} closeOnClick>
            All repositories
          </DropdownMenuRadioItem>
          {repositoryOptions}
        </DropdownMenuRadioGroup>
      </FilterMenu>
      <FilterMenu
        label="Labels"
        value={
          chosenLabels.length === 0
            ? "Labels"
            : chosenLabels.length === 1 && onlyLabel
              ? onlyLabel
              : `${chosenLabels.length} labels`
        }
      >
        {labelOptions ?? <DropdownMenuItem disabled>No labels here</DropdownMenuItem>}
        {chosenLabels.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onLabelsClear}>Clear labels</DropdownMenuItem>
          </>
        )}
      </FilterMenu>
    </div>
  );
}
