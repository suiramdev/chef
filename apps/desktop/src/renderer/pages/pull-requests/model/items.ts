import type { ForgeItem, ForgeItemRelation, ForgeProvider } from "@chef/domain";

export type ItemKind = ForgeItem["kind"];

export type ItemGroup = {
  relation: ForgeItemRelation;
  title: string;
  items: ReadonlyArray<ForgeItem>;
};

const groupOrder: Record<
  ItemKind,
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

const promptLimit = 16384;

const issueForges: Partial<Record<ForgeProvider, string>> = {
  github: "GitHub ",
  gitlab: "GitLab ",
};

export function itemKey(item: ForgeItem): string {
  return `${item.kind}:${item.hostname}/${item.repository}#${item.number}`;
}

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

export function groupItems(
  items: ReadonlyArray<ForgeItem>,
  kind: ItemKind,
): ReadonlyArray<ItemGroup> {
  const order = groupOrder[kind];
  const ofKind = items.filter((item) => item.kind === kind);

  return order
    .map(({ relation, title }) => ({
      relation,
      title,
      items: ofKind.filter(
        (item) =>
          order.find((group) => item.relations.includes(group.relation))?.relation === relation,
      ),
    }))
    .filter((group) => group.items.length > 0);
}

export function issuePrompt(item: ForgeItem): string {
  const forge = issueForges[item.provider] ?? "";
  const heading = `Work on ${forge}issue ${item.repository}#${item.number}: ${item.title}\n${item.url}`;
  const body = item.body.trim();

  if (!body) return heading;
  const room = promptLimit - heading.length - 2;

  return `${heading}\n\n${body.length > room ? `${body.slice(0, room - 1)}…` : body}`;
}
