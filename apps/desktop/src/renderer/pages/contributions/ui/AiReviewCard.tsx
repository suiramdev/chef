import { formatDuration } from "@chef/client-runtime/agent-trace";
import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { plural } from "@chef/client-runtime/plural";
import type { AiReview } from "@chef/domain";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { userMessage, type AiReviewCommand } from "../../../shared/api";
import { isClosed, useReviewFindings } from "../model/use-review-findings";
import {
  AiReviewCardView,
  ReviewApprovalView,
  ReviewFindingsView,
  ReviewNoticeView,
  ReviewProgressView,
  ReviewSummaryView,
} from "./AiReviewCardView";
import { FindingRow, ReviewerIcon, useFindingHandOff } from "./Finding";
import { useItem } from "./item-context";
import { PublishFindings } from "./PublishFindings";

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);

    return () => window.clearInterval(timer);
  }, []);

  return formatDuration(Math.max(1, Math.floor((now - Date.parse(since)) / 1000)));
}

export function RunningAiReview({ review }: { review: AiReview }) {
  const { now, aiReviews, reviewCardId } = useItem();
  const [busy, setBusy] = useState(false);
  const { approval } = review;

  async function send(command: AiReviewCommand) {
    setBusy(true);

    try {
      await aiReviews.run(command);
    } catch (failure) {
      toast.error("The AI review didn’t get your answer", { description: userMessage(failure) });
    } finally {
      setBusy(false);
    }
  }

  function answer(decision: "allow" | "deny") {
    if (approval)
      void send({
        type: "answer-ai-review",
        reviewId: review.id,
        approvalId: approval.id,
        decision,
      });
  }

  return (
    <AiReviewCardView
      id={reviewCardId}
      agent={review.agent.name}
      agentIcon={<ReviewerIcon review={review} className="size-5" />}
      verb="is reading the changes"
      now={now}
    >
      <ReviewProgressView
        activity={review.activity ?? "Working"}
        elapsed={<Elapsed since={review.createdAt} />}
        stopping={busy && !approval}
        onStop={() => void send({ type: "stop-ai-review", reviewId: review.id })}
      />
      {approval && (
        <ReviewApprovalView
          tool={approval.toolName}
          detail={approval.detail}
          reason={approval.reason}
          busy={busy}
          onAllow={() => answer("allow")}
          onDeny={() => answer("deny")}
        />
      )}
    </AiReviewCardView>
  );
}

export function UnfinishedAiReview({ review }: { review: AiReview }) {
  const { detail, now, reviewCardId, setReviewPanel } = useItem();

  return (
    <AiReviewCardView
      id={reviewCardId}
      agent={review.agent.name}
      agentIcon={<ReviewerIcon review={review} className="size-5" />}
      verb="didn’t finish"
      timestamp={review.endedAt ?? review.createdAt}
      now={now}
    >
      <ReviewNoticeView
        problem={review.status === "failed"}
        action={detail.state === "open" ? "Start again" : undefined}
        onAction={() => setReviewPanel("start")}
      >
        {review.message ?? "The review ended early."}
      </ReviewNoticeView>
    </AiReviewCardView>
  );
}

function Findings({ review }: { review: AiReview }) {
  const { itemId, detail, aiReviews } = useItem();
  const { findings, open } = useReviewFindings(itemId, aiReviews.reviews);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [publishing, setPublishing] = useState(false);
  const openFindings = findings.flatMap(({ finding, standing }) =>
    standing.type === "open" ? [finding] : [],
  );

  const selected = openFindings.filter(({ id }) => chosen.has(id));
  const { fix, sendMenu } = useFindingHandOff(review, selected);
  const [first] = openFindings;

  function select(id: string, value: boolean) {
    setChosen((previous) => {
      const next = new Set(previous);

      if (value) next.add(id);
      else next.delete(id);

      return next;
    });
  }

  if (findings.length === 0) return null;

  return (
    <>
      <ReviewFindingsView
        heading={
          open === findings.length ? plural(open, "problem") : `${open} of ${findings.length} open`
        }
        selectable={openFindings.length}
        selected={selected.length}
        sendMenu={sendMenu}
        forgeName={forgeCopy(detail.provider).name}
        onSelectAll={() => setChosen(new Set(openFindings.map(({ id }) => id)))}
        onClear={() => setChosen(new Set())}
        onFix={fix}
        onPublish={
          detail.viewer.canComment && detail.state === "open"
            ? () => setPublishing(true)
            : undefined
        }
      >
        {findings.map(({ finding, standing }) => (
          <FindingRow
            key={finding.id}
            review={review}
            finding={finding}
            standing={standing}
            open={
              toggled.get(finding.id) ??
              (finding === first && selected.length === 0 && !isClosed(standing))
            }
            selected={chosen.has(finding.id)}
            onOpenChange={(value) =>
              setToggled((previous) => new Map(previous).set(finding.id, value))
            }
            onSelectedChange={(value) => select(finding.id, value)}
          />
        ))}
      </ReviewFindingsView>
      <PublishFindings
        review={review}
        findings={selected}
        open={publishing}
        onOpenChange={setPublishing}
      />
    </>
  );
}

export function CompletedAiReview({ review }: { review: AiReview }) {
  const { detail, now, aiReviews, reviewCardId, setReviewPanel } = useItem();
  const [latest] = aiReviews.reviews;
  const outdated = review.headCommit !== detail.pullRequest?.headCommit;
  const canStart = detail.state === "open" && latest?.status !== "running";
  const again = canStart ? () => setReviewPanel("start") : undefined;

  return (
    <AiReviewCardView
      id={latest === review ? reviewCardId : undefined}
      agent={review.agent.name}
      agentIcon={<ReviewerIcon review={review} className="size-5" />}
      verb="reviewed"
      commit={review.headCommit}
      timestamp={review.endedAt ?? review.createdAt}
      now={now}
      outdated={outdated}
      onAgain={again}
    >
      {outdated && (
        <ReviewNoticeView action={again && "Review again"} onAction={again}>
          New commits arrived. Some lines may have moved.
        </ReviewNoticeView>
      )}
      {review.result && (
        <ReviewSummaryView
          text={
            review.result.verdict === "no-findings"
              ? `**No problems found.** ${review.result.summary}`
              : review.result.summary
          }
          readOnlyNote={
            review.runsCommands
              ? undefined
              : `This comes from a fork, so ${review.agent.name} read the code without running it.`
          }
        />
      )}
      <Findings key={review.id} review={review} />
    </AiReviewCardView>
  );
}
