import type { ForgeReviewComment } from "@chef/domain";
import { create } from "zustand";

export type DraftComment = ForgeReviewComment & {
  id: string;
  headCommit: string;
  findingId: string | null;
};

export type DraftPlace = Omit<DraftComment, "id" | "body">;

type ReviewDraftState = {
  drafts: Partial<Record<string, ReadonlyArray<DraftComment>>>;
  commentDrafted(itemId: string, place: DraftPlace, body: string): void;
  commentRewritten(itemId: string, id: string, body: string): void;
  commentDiscarded(itemId: string, id: string): void;
  reviewSent(itemId: string, ids: ReadonlySet<string>): void;
};

const none: ReadonlyArray<DraftComment> = [];

export const useReviewDraftStore = create<ReviewDraftState>()((set) => {
  function change(
    itemId: string,
    next: (drafts: ReadonlyArray<DraftComment>) => ReadonlyArray<DraftComment>,
  ) {
    set(({ drafts }) => ({ drafts: { ...drafts, [itemId]: next(drafts[itemId] ?? none) } }));
  }

  return {
    drafts: {},
    commentDrafted(itemId, place, body) {
      change(itemId, (drafts) => [...drafts, { ...place, body, id: crypto.randomUUID() }]);
    },
    commentRewritten(itemId, id, body) {
      change(itemId, (drafts) =>
        drafts.map((draft) => (draft.id === id ? { ...draft, body } : draft)),
      );
    },
    commentDiscarded(itemId, id) {
      change(itemId, (drafts) => drafts.filter((draft) => draft.id !== id));
    },
    reviewSent(itemId, ids) {
      change(itemId, (drafts) => drafts.filter((draft) => !ids.has(draft.id)));
    },
  };
});

export function useReviewDrafts(itemId: string): ReadonlyArray<DraftComment> {
  return useReviewDraftStore((store) => store.drafts[itemId] ?? none);
}
