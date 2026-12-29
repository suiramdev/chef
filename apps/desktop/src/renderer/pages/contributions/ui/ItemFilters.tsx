import type { ItemFilters as Filters } from "@chef/client-runtime/forge-item-groups";
import { forgeRepositoryKey } from "@chef/client-runtime/forge-repository";
import type { ForgeItem, ForgeItemScope, ForgeLabel } from "@chef/domain";

import { ItemFiltersView, LabelOptionView, RepositoryOptionView } from "./ItemFiltersView";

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

  function toggleLabel(name: string, checked: boolean) {
    const next = new Set(filters.labels);

    if (checked) next.add(name);
    else next.delete(name);

    onFiltersChange({ ...filters, labels: next });
  }

  return (
    <ItemFiltersView
      involving={scope.involving}
      state={scope.state}
      repository={filters.repository}
      repositoryName={chosen?.repository}
      chosenLabels={[...filters.labels]}
      onInvolvingChange={(involving) => onScopeChange({ ...scope, involving })}
      onStateChange={(state) => onScopeChange({ ...scope, state })}
      onRepositoryChange={(value) =>
        onFiltersChange({
          ...filters,
          repository:
            repositories.map(forgeRepositoryKey).find((repository) => repository === value) ?? null,
        })
      }
      onLabelsClear={() => onFiltersChange({ ...filters, labels: new Set() })}
      repositoryOptions={repositories.map((item) => (
        <RepositoryOptionView
          key={forgeRepositoryKey(item)}
          value={forgeRepositoryKey(item)}
          name={item.repository}
          provider={item.provider}
        />
      ))}
      labelOptions={
        labels.size === 0
          ? undefined
          : [...labels.values()]
              .toSorted((left, right) => left.name.localeCompare(right.name))
              .map((label) => (
                <LabelOptionView
                  key={label.name}
                  name={label.name}
                  color={label.color}
                  checked={filters.labels.has(label.name)}
                  onCheckedChange={(checked) => toggleLabel(label.name, checked)}
                />
              ))
      }
    />
  );
}
