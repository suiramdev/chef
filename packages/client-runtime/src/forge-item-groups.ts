import type { ForgeItem, ForgeItemKind, ForgeItemRelation } from "@chef/domain";

import { forgeRepositoryKey } from "./forge-repository";

export type ItemGroup = {
  relation: ForgeItemRelation;
  title: string;
  items: ReadonlyArray<ForgeItem>;
};

export type ItemFilters = {
  repository: string | null;
  labels: ReadonlySet<string>;
};

export const noFilters: ItemFilters = { repository: null, labels: new Set() };

const groupOrder: Record<
  ForgeItemKind,
  ReadonlyArray<{ relation: ForgeItemRelation; title: string }>
> = {
  "pull-request": [
    { relation: "review-requested", title: "Waiting on your review" },
    { relation: "assigned", title: "Assigned to you" },
    { relation: "authored", title: "Opened by you" },
  ],
  issue: [
    { relation: "assigned", title: "Assigned to you" },
    { relation: "authored", title: "Opened by you" },
  ],
};

export function matches(item: ForgeItem, query: string): boolean {
  const haystack = [
    item.title,
    item.repository,
    `#${item.number}`,
    `!${item.number}`,
    item.author ?? "",
    item.branch ?? "",
    ...item.labels.map((label) => label.name),
  ]
    .join("\n")
    .toLowerCase();

  return query
    .toLowerCase()
    .split(/\s+/)
    .every((token) => haystack.includes(token));
}

export function passes(item: ForgeItem, { repository, labels }: ItemFilters): boolean {
  if (repository !== null && forgeRepositoryKey(item) !== repository) return false;
  const names = new Set(item.labels.map((label) => label.name));

  return [...labels].every((label) => names.has(label));
}

export function groupItems(
  items: ReadonlyArray<ForgeItem>,
  kind: ForgeItemKind,
): ReadonlyArray<ItemGroup> {
  const order = groupOrder[kind];

  return order
    .map(({ relation, title }) => ({
      relation,
      title,
      items: items.filter(
        (item) =>
          order.find((group) => item.relations.includes(group.relation))?.relation === relation,
      ),
    }))
    .filter((group) => group.items.length > 0);
}
