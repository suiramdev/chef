import type { ForgeItemDetail } from "@chef/domain";
import { createContext, useContext } from "react";

import type { AiReviews } from "../model/use-ai-reviews";
import type { ItemAct } from "../model/use-forge-item";
import type { ItemFiles } from "../model/use-item-files";

export type ItemTab = "conversation" | "commits" | "checks" | "files";

export type ReviewPanel = "start" | "finish";

export type ShownFile = { path: string; findingId?: string };

export type ItemContextValue = {
  itemId: string;
  detail: ForgeItemDetail;
  now: number;
  tab: ItemTab;
  act: ItemAct;
  refresh(): Promise<void>;
  aiReviews: AiReviews;
  files: ItemFiles;
  shown: ShownFile | undefined;
  reviewPanel: ReviewPanel | null;
  reviewCardId: string;
  announce(message: string): void;
  openTab(tab: ItemTab): void;
  openFile(file: ShownFile): void;
  clearShown(): void;
  openReview(): void;
  setReviewPanel(panel: ReviewPanel | null): void;
};

export type PullRequestDetail = NonNullable<ForgeItemDetail["pullRequest"]>;

export const ItemContext = createContext<ItemContextValue | null>(null);

export function useItem(): ItemContextValue {
  const item = useContext(ItemContext);

  if (!item) throw new Error("The item is unavailable outside its page");

  return item;
}
