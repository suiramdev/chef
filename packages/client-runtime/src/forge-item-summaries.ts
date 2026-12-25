import type { ForgeItem, ForgeItemTarget } from "@chef/domain";
import { Option } from "effect";

import { forgeItemId, forgeItemReference, parseForgeItemId } from "./forge-item-id";

export type ForgeItemSummary = Pick<ForgeItem, "title" | "state" | "draft" | "url">;

const summaries = new Map<string, ForgeItemSummary>();
const listeners = new Set<() => void>();

export function rememberForgeItems(items: ReadonlyArray<ForgeItemTarget & ForgeItemSummary>): void {
  let renamed = false;

  for (const item of items) {
    const id = forgeItemId(item);
    const { title, state, draft, url } = item;

    if (summaries.get(id)?.title !== title) renamed = true;
    summaries.set(id, { title, state, draft, url });
  }

  if (!renamed) return;

  for (const listener of listeners) listener();
}

export const forgeItemSummary = (id: string): ForgeItemSummary | undefined => summaries.get(id);

export function forgeItemTab(id: string): { title: string; kind: ForgeItem["kind"] } {
  return Option.match(parseForgeItemId(id), {
    onNone: () => ({ title: "Contributions", kind: "pull-request" }),
    onSome: (item) => {
      const reference = forgeItemReference(item);
      const known = summaries.get(id);

      return { title: known ? `${reference} ${known.title}` : reference, kind: item.kind };
    },
  });
}

export function onForgeItemRenamed(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}
