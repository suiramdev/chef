import type { ForgeItemDetail } from "@chef/domain";
import { createContext, useContext } from "react";

import type { AiReviews } from "../model/use-ai-reviews";
import type { ItemAct } from "../model/use-forge-item";

export type ItemTab = "conversation" | "commits" | "checks" | "files" | "ai-review";

export type ItemContextValue = {
  itemId: string;
  detail: ForgeItemDetail;
  now: number;
  tab: ItemTab;
  act: ItemAct;
  aiReviews: AiReviews;
  shownFile?: { path: string };
  announce(message: string): void;
  openTab(tab: ItemTab, path?: string): void;
  refresh(): Promise<void>;
};

export type PullRequestDetail = NonNullable<ForgeItemDetail["pullRequest"]>;

export const ItemContext = createContext<ItemContextValue | null>(null);

export function useItem(): ItemContextValue {
  const item = useContext(ItemContext);

  if (!item) throw new Error("The item is unavailable outside its page");

  return item;
}
