import { useState } from "react";

import { userMessage } from "../../../shared/api";
import { useReviewDrafts, useReviewDraftStore } from "../model/review-drafts";
import { FinishReviewView, type Verdict } from "./FinishReviewView";
import { useItem, type PullRequestDetail } from "./item-context";

export function FinishReview({ pullRequest }: { pullRequest: PullRequestDetail }) {
  const { itemId, detail, tab, act, announce, openTab } = useItem();
  const drafts = useReviewDrafts(itemId);
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState("");
  const [chosen, setChosen] = useState<Verdict>("comment");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const own = detail.author !== null && detail.author === detail.viewer.name;
  const verdict = own ? "comment" : chosen;
  const empty = verdict !== "approve" && drafts.length === 0 && !summary.trim();
  const [draftCommit, ...otherCommits] = new Set(drafts.map((draft) => draft.headCommit));
  const outdated = drafts.some((draft) => draft.headCommit !== pullRequest.headCommit);
  const awaited = pullRequest.reviewers.some(
    (reviewer) => reviewer.name === detail.viewer.name && reviewer.state === "waiting",
  );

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

      useReviewDraftStore.getState().reviewSent(itemId, new Set(drafts.map((draft) => draft.id)));

      announce("Review sent.");
      setSummary("");
      setChosen("comment");
      setOpen(false);
    } catch (failure) {
      setError(`Your review wasn’t sent. ${userMessage(failure)}`);
    } finally {
      setSending(false);
    }
  }

  return (
    <FinishReviewView
      open={open}
      own={own}
      awaited={awaited}
      comments={drafts.length}
      outdated={outdated}
      summary={summary}
      verdict={verdict}
      empty={empty}
      sending={sending}
      error={error}
      onOpenChange={(next) => {
        if (sending) return;
        if (next && tab !== "files" && drafts.length === 0) return openTab("files");
        setOpen(next);
      }}
      onSummaryChange={setSummary}
      onVerdictChange={setChosen}
      onSend={() => void send()}
      onCancel={() => setOpen(false)}
    />
  );
}
