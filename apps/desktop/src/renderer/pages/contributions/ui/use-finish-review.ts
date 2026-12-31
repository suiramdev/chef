import { useState, type ComponentProps } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { useReviewDrafts, useReviewDraftStore } from "../model/review-drafts";
import type { FinishReviewView, Verdict } from "./FinishReviewView";
import { useItem, type PullRequestDetail } from "./item-context";

export function useFinishReview(
  pullRequest: PullRequestDetail,
): ComponentProps<typeof FinishReviewView> {
  const { itemId, detail, act, aiReviews, announce, setReviewPanel } = useItem();
  const drafts = useReviewDrafts(itemId);
  const [summary, setSummary] = useState("");
  const [chosen, setChosen] = useState<Verdict>("comment");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const own = detail.author !== null && detail.author === detail.viewer.name;
  const verdict = own ? "comment" : chosen;
  const empty = verdict !== "approve" && drafts.length === 0 && !summary.trim();
  const [draftCommit, ...otherCommits] = new Set(drafts.map((draft) => draft.headCommit));
  const outdated = drafts.some((draft) => draft.headCommit !== pullRequest.headCommit);

  function markFindings() {
    const sent = new Set(drafts.flatMap(({ findingId }) => findingId ?? []));
    const review = aiReviews.reviews.find(({ status }) => status === "completed");
    const findingIds =
      review?.findings.flatMap(({ id, state, publishedAt }) =>
        sent.has(id) && publishedAt === null && (state === "confirmed" || state === "unverified")
          ? [id]
          : [],
      ) ?? [];

    if (!review || findingIds.length === 0) return;
    aiReviews
      .run({ type: "mark-ai-findings-published", reviewId: review.id, findingIds })
      .catch((failure) =>
        toast.error("The AI review doesn’t show what you published", {
          description: userMessage(failure),
        }),
      );
  }

  async function send() {
    if (sending || empty) return;
    setSending(true);
    setError(undefined);

    try {
      await act({
        type: "review",
        verdict,
        body: summary,
        headCommit: draftCommit && otherCommits.length === 0 ? draftCommit : pullRequest.headCommit,
        comments: drafts.map(({ path, originalPath, line, otherLine, side, body }) => ({
          path,
          originalPath,
          line,
          otherLine,
          side,
          body,
        })),
      });

      markFindings();
      useReviewDraftStore.getState().reviewSent(itemId, new Set(drafts.map((draft) => draft.id)));

      announce("Review sent.");
      setSummary("");
      setChosen("comment");
      setReviewPanel(null);
    } catch (failure) {
      setError(`Your review wasn’t sent. ${userMessage(failure)}`);
    } finally {
      setSending(false);
    }
  }

  return {
    own,
    comments: drafts.length,
    outdated,
    summary,
    verdict,
    empty,
    sending,
    error,
    onSummaryChange: setSummary,
    onVerdictChange: setChosen,
    onSend: () => void send(),
    onCancel: () => setReviewPanel(null),
  };
}
