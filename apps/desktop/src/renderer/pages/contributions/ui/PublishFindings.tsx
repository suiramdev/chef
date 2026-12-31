import { forgeCopy } from "@chef/client-runtime/forge-copy";
import type { AiFinding, AiReview, ForgeItemFile } from "@chef/domain";
import { useState } from "react";

import { userMessage } from "../../../shared/api";
import { commentPlace, commentText, findingPlace, summaryText } from "../lib/ai-review";
import { ChangedFilesLoadView } from "./ChangedFilesLoadView";
import { useItem } from "./item-context";
import { PublishedCommentView, PublishFindingsView, PublishFormView } from "./PublishFindingsView";

function PublishForm({
  review,
  findings,
  files,
  onDone,
}: {
  review: AiReview;
  findings: ReadonlyArray<AiFinding>;
  files: ReadonlyArray<ForgeItemFile>;
  onDone(): void;
}) {
  const { aiReviews, announce, refresh } = useItem();
  const [summary, setSummary] = useState("");
  const [comments, setComments] = useState(() =>
    findings.map((finding) => {
      const place = commentPlace(finding, files);

      return { finding, place, body: place ? commentText(finding) : summaryText(finding) };
    }),
  );

  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const empty = comments.length === 0 || comments.some(({ body }) => !body.trim());

  async function publish() {
    if (sending || empty) return;
    setSending(true);
    setError(undefined);

    try {
      await aiReviews.run({
        type: "publish-ai-review",
        reviewId: review.id,
        findingIds: comments.map(({ finding }) => finding.id),
        body: [summary.trim(), ...comments.flatMap(({ place, body }) => (place ? [] : [body]))]
          .filter(Boolean)
          .join("\n\n"),
        comments: comments.flatMap(({ place, body }) => (place ? [{ ...place, body }] : [])),
      });

      announce("Comments published.");
      void refresh();
      onDone();
    } catch (failure) {
      setError(`Nothing was published. ${userMessage(failure)}`);
      setSending(false);
    }
  }

  return (
    <PublishFormView
      summary={summary}
      count={comments.length}
      sending={sending}
      empty={empty}
      error={error}
      onSummaryChange={setSummary}
      onSend={() => void publish()}
      onCancel={onDone}
    >
      {comments.map((comment) => (
        <PublishedCommentView
          key={comment.finding.id}
          place={findingPlace(comment.finding)}
          body={comment.body}
          inSummary={!comment.place}
          disabled={sending}
          onBodyChange={(body) =>
            setComments((previous) =>
              previous.map((item) => (item.finding === comment.finding ? { ...item, body } : item)),
            )
          }
          onLeaveOut={() =>
            setComments((previous) => previous.filter((item) => item.finding !== comment.finding))
          }
        />
      ))}
    </PublishFormView>
  );
}

export function PublishFindings({
  review,
  findings,
  open,
  onOpenChange,
}: {
  review: AiReview;
  findings: ReadonlyArray<AiFinding>;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { detail, files } = useItem();
  const { load, retry } = files;
  const outdated = review.headCommit !== detail.pullRequest?.headCommit;

  return (
    <PublishFindingsView
      open={open}
      forgeName={forgeCopy(detail.provider).name}
      viewer={detail.viewer.name}
      onOpenChange={onOpenChange}
    >
      {load.files ? (
        <PublishForm
          review={review}
          findings={findings}
          files={outdated ? [] : load.files}
          onDone={() => onOpenChange(false)}
        />
      ) : (
        <ChangedFilesLoadView error={load.error} onRetry={retry} />
      )}
    </PublishFindingsView>
  );
}
