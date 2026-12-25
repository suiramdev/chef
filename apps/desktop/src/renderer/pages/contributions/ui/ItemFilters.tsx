import type { ItemFilters as Filters } from "@chef/client-runtime/forge-item-groups";
import { forgeRepositoryKey } from "@chef/client-runtime/forge-repository";
import type { ForgeItem, ForgeItemScope, ForgeLabel } from "@chef/domain";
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
import type { ReactNode } from "react";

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

export function ItemFilters({
  items,
  repositories,
  scope,
  filters,
  onScopeChange,
  onFiltersChange,
}: {
  items: ReadonlyArray<ForgeItem>;
  repositories: ReadonlyArray<Pick<ForgeItem, "provider" | "hostname" | "repository">>;
  scope: ForgeItemScope;
  filters: Filters;
  onScopeChange(scope: ForgeItemScope): void;
  onFiltersChange(filters: Filters): void;
}) {
  const labels = new Map<string, ForgeLabel>(
    items.flatMap((item) => item.labels).map((label) => [label.name, label]),
  );

  for (const name of filters.labels) if (!labels.has(name)) labels.set(name, { name, color: "" });

  const chosen = repositories.find((item) => forgeRepositoryKey(item) === filters.repository);
  const [onlyLabel] = filters.labels;

  function toggleLabel(name: string, checked: boolean) {
    const next = new Set(filters.labels);

    if (checked) next.add(name);
    else next.delete(name);

    onFiltersChange({ ...filters, labels: next });
  }

  return (
    <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-1">
      <FilterMenu label="Who" value={scope.involving ? "Involving me" : "Everyone"}>
        <DropdownMenuRadioGroup
          value={scope.involving ? "me" : "everyone"}
          onValueChange={(value) => onScopeChange({ ...scope, involving: value === "me" })}
        >
          <DropdownMenuRadioItem value="me" closeOnClick>
            Involving me
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="everyone" closeOnClick>
            Everyone
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </FilterMenu>
      <FilterMenu label="State" value={scope.state === "open" ? "Open" : "Closed"}>
        <DropdownMenuRadioGroup
          value={scope.state}
          onValueChange={(value) =>
            onScopeChange({ ...scope, state: value === "closed" ? "closed" : "open" })
          }
        >
          <DropdownMenuRadioItem value="open" closeOnClick>
            Open
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="closed" closeOnClick>
            Closed
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </FilterMenu>
      <FilterMenu label="Repository" value={chosen?.repository ?? "All repositories"}>
        <DropdownMenuRadioGroup
          value={filters.repository ?? allRepositories}
          onValueChange={(value) =>
            onFiltersChange({
              ...filters,
              repository:
                repositories.map(forgeRepositoryKey).find((repository) => repository === value) ??
                null,
            })
          }
        >
          <DropdownMenuRadioItem value={allRepositories} closeOnClick>
            All repositories
          </DropdownMenuRadioItem>
          {repositories.map((item) => (
            <DropdownMenuRadioItem
              key={forgeRepositoryKey(item)}
              value={forgeRepositoryKey(item)}
              closeOnClick
            >
              <ForgeLogo provider={item.provider} />
              {item.repository}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </FilterMenu>
      <FilterMenu
        label="Labels"
        value={
          filters.labels.size === 0
            ? "Labels"
            : filters.labels.size === 1 && onlyLabel
              ? onlyLabel
              : `${filters.labels.size} labels`
        }
      >
        {labels.size === 0 && <DropdownMenuItem disabled>No labels here</DropdownMenuItem>}
        {[...labels.values()]
          .toSorted((left, right) => left.name.localeCompare(right.name))
          .map((label) => (
            <DropdownMenuCheckboxItem
              key={label.name}
              checked={filters.labels.has(label.name)}
              onCheckedChange={(checked) => toggleLabel(label.name, checked)}
            >
              <LabelDot color={label.color} />
              {label.name}
            </DropdownMenuCheckboxItem>
          ))}
        {filters.labels.size > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onFiltersChange({ ...filters, labels: new Set() })}>
              Clear labels
            </DropdownMenuItem>
          </>
        )}
      </FilterMenu>
    </div>
  );
}
