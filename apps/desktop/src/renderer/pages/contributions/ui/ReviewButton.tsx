import { useState } from "react";

import { useReviewDrafts } from "../model/review-drafts";
import { useReviewFindings } from "../model/use-review-findings";
import { FinishReviewView } from "./FinishReviewView";
import { useItem, type PullRequestDetail, type ReviewPanel } from "./item-context";
import { ReviewButtonView } from "./ReviewButtonView";
import { StartAiReview } from "./StartAiReview";
import { useFinishReview } from "./use-finish-review";

export function ReviewButton({ pullRequest }: { pullRequest: PullRequestDetail }) {
  const { itemId, detail, tab, aiReviews, reviewPanel, openTab, openReview, setReviewPanel } =
    useItem();

  const drafts = useReviewDrafts(itemId).length;
  const { open } = useReviewFindings(itemId, aiReviews.reviews);
  const finish = useFinishReview(pullRequest);
  const [shown, setShown] = useState<ReviewPanel>("start");
  const running = aiReviews.reviews[0]?.status === "running";
  const mainPanel = drafts > 0 ? "finish" : running || open > 0 ? null : "start";
  const { canComment } = detail.viewer;

  if (reviewPanel && reviewPanel !== shown) setShown(reviewPanel);

  return (
    <ReviewButtonView
      label={
        drafts > 0
          ? `Finish review (${drafts})`
          : running
            ? "Reviewing…"
            : open > 0
              ? `AI review (${open})`
              : "AI review"
      }
      ai={drafts === 0}
      opensPanel={mainPanel !== null}
      open={reviewPanel !== null}
      panelLabel={shown === "start" ? "AI review" : "Finish your review"}
      onOpenChange={(next) => {
        if (!finish.sending) setReviewPanel(next ? mainPanel : null);
      }}
      onGo={openReview}
      onManual={
        canComment && drafts === 0
          ? () => (tab === "files" ? setReviewPanel("finish") : openTab("files"))
          : undefined
      }
      onAiReview={
        mainPanel === "start" ? undefined : () => (running ? openReview() : setReviewPanel("start"))
      }
    >
      {shown === "start" ? <StartAiReview /> : <FinishReviewView {...finish} />}
    </ReviewButtonView>
  );
}
