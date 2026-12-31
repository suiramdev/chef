import { forgeItemReference } from "@chef/client-runtime/forge-item-id";
import type { AiReview, ForgeItemTarget } from "@chef/domain";
import { useCallback, useEffect, useMemo, useState } from "react";

import { desktop, userMessage, type AiReviewCommand } from "../../../shared/api";

export type AiReviews = {
  reviews: ReadonlyArray<AiReview>;
  loading: boolean;
  error?: string;
  run(command: AiReviewCommand): Promise<AiReview>;
};

export const sameItem = (left: ForgeItemTarget, right: ForgeItemTarget) =>
  left.provider === right.provider &&
  left.hostname === right.hostname &&
  forgeItemReference(left).toLowerCase() === forgeItemReference(right).toLowerCase() &&
  left.repository.toLowerCase() === right.repository.toLowerCase();

const withReview = (reviews: ReadonlyArray<AiReview>, review: AiReview) =>
  reviews.some(({ id }) => id === review.id)
    ? reviews.map((item) => (item.id === review.id ? review : item))
    : [review, ...reviews].toSorted((left, right) => right.createdAt.localeCompare(left.createdAt));

export function useAiReviews(target: ForgeItemTarget): AiReviews {
  const [reviews, setReviews] = useState<ReadonlyArray<AiReview>>([]);
  const [loading, setLoading] = useState(target.kind === "pull-request");
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (target.kind !== "pull-request") return;
    let current = true;
    const changed = new Set<string>();

    const stop = desktop.onAiReviewChange((review) => {
      if (!sameItem(review.item, target)) return;
      changed.add(review.id);
      setReviews((previous) => withReview(previous, review));
    });

    desktop.aiReviews(target).then(
      (loaded) => {
        if (!current) return;
        setReviews((previous) =>
          previous.filter(({ id }) => changed.has(id)).reduce(withReview, loaded),
        );

        setError(undefined);
        setLoading(false);
      },
      (failure) => {
        if (!current) return;
        setError(userMessage(failure));
        setLoading(false);
      },
    );

    return () => {
      current = false;
      stop();
    };
  }, [target]);

  const run = useCallback(async (command: AiReviewCommand) => {
    const review = await desktop.aiReview(command);

    setReviews((previous) =>
      previous.some(({ id }) => id === review.id) && review.status === "running"
        ? previous
        : withReview(previous, review),
    );

    return review;
  }, []);

  return useMemo(() => ({ reviews, loading, error, run }), [reviews, loading, error, run]);
}
