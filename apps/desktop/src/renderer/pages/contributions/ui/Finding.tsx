import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { findingsPrompt } from "@chef/client-runtime/forge-item-prompts";
import type { AiFinding, AiReview } from "@chef/domain";
import { IconAi } from "@pixilui/icons/react/ai";
import { useEffect, useRef, useState } from "react";

import { OwnerIcon } from "../../../features/select-owner";
import { useDesktopState } from "../../../shared/api";
import { commentPlace, commentText, findingPlace, summaryText } from "../lib/ai-review";
import { useReviewDraftStore } from "../model/review-drafts";
import { isClosed, type FindingStanding, type ReviewFinding } from "../model/use-review-findings";
import { useStartMission } from "../model/use-start-mission";
import { ChangedFilesLoadView } from "./ChangedFilesLoadView";
import {
  FindingActionsView,
  FindingDetailsView,
  FindingRowView,
  FindingStatusView,
  LineFindingView,
  SendToAgentView,
} from "./FindingView";
import { useItem } from "./item-context";
import { itemNoun } from "./item-parts";
import { AgentChoices } from "./StartMission";
import { WriteBox } from "./WriteBox";

export function ReviewerIcon({ review, className }: { review: AiReview; className: string }) {
  const { view } = useDesktopState();
  const bot =
    view.status === "ready"
      ? view.snapshot.bots.find(({ id }) => id === review.agent.id)
      : undefined;

  return bot ? (
    <OwnerIcon owner={bot} className={className} />
  ) : (
    <IconAi aria-hidden="true" className={className} />
  );
}

export function useFindingHandOff(review: AiReview, findings: ReadonlyArray<AiFinding>) {
  const { detail } = useItem();
  const start = useStartMission(detail);
  const source = { agent: review.agent.name, headCommit: review.headCommit };

  return {
    fix: start
      ? () =>
          start(findingsPrompt(detail, source, findings, "Fix"), {
            reviewId: review.id,
            findingIds: findings.map(({ id }) => id),
          })
      : undefined,
    sendMenu: (
      <SendToAgentView
        what={`${findings.length === 1 ? "this finding" : "these findings"} and the ${itemNoun(detail)}`}
        disabled={findings.length === 0}
      >
        <AgentChoices prompt={() => findingsPrompt(detail, source, findings, "Look at")} />
      </SendToAgentView>
    ),
  };
}

function Status({ finding, standing }: { finding: AiFinding; standing: FindingStanding }) {
  switch (standing.type) {
    case "open":
      return (
        <FindingStatusView>
          {finding.state === "confirmed" ? "Confirmed" : "Not checked"}
        </FindingStatusView>
      );
    case "mission":
      return (
        <FindingStatusView>
          {standing.entry.working ? "Being fixed in a mission" : "In a mission"}
        </FindingStatusView>
      );
    case "drafted":
      return <FindingStatusView>In your review</FindingStatusView>;
    case "published":
      return <FindingStatusView>Published</FindingStatusView>;
    case "dismissed":
      return <FindingStatusView>{`Dismissed: ${finding.dismissedReason ?? ""}`}</FindingStatusView>;
    case "resolved":
      return (
        <FindingStatusView done>
          {finding.resolvedIn ? `Fixed in ${finding.resolvedIn.slice(0, 7)}` : "Fixed"}
        </FindingStatusView>
      );
  }
}

function CommentBox({
  review,
  finding,
  onDone,
}: {
  review: AiReview;
  finding: AiFinding;
  onDone(): void;
}) {
  const { itemId, detail, files, aiReviews, announce, refresh } = useItem();
  const { name } = forgeCopy(detail.provider);
  const loaded = files.load.files;

  if (!loaded) return <ChangedFilesLoadView error={files.load.error} onRetry={files.retry} />;

  const outdated = review.headCommit !== detail.pullRequest?.headCommit;
  const place = outdated ? undefined : commentPlace(finding, loaded);

  return (
    <WriteBox
      label={`Your comment on ${name}`}
      placeholder="Write a comment"
      initialBody={place ? commentText(finding) : summaryText(finding)}
      sendLabel="Publish comment"
      failure="Nothing was published."
      autoFocus
      primary
      note={
        place
          ? `Posted as ${detail.viewer.name}, on line ${place.line}`
          : outdated
            ? "Goes in the summary: new commits arrived since this review"
            : "Goes in the summary: this line isn’t part of the change"
      }
      resetLabel={`Reset to ${review.agent.name}’s text`}
      secondary={
        place && {
          label: "Add to my review",
          onSend: (body) => {
            useReviewDraftStore.getState().commentDrafted(
              itemId,
              {
                ...place,
                headCommit: review.headCommit,
                findingId: finding.id,
              },
              body,
            );

            announce("Added to your review.");
            onDone();
          },
        }
      }
      onCancel={onDone}
      onSend={async (body) => {
        await aiReviews.run({
          type: "publish-ai-review",
          reviewId: review.id,
          findingIds: [finding.id],
          body: place ? "" : body,
          comments: place ? [{ ...place, body }] : [],
        });

        announce("Comment published.");
        void refresh();
        onDone();
      }}
    />
  );
}

function FindingContent({ review, finding, standing }: ReviewFinding & { review: AiReview }) {
  const { detail, aiReviews, announce } = useItem();
  const [writing, setWriting] = useState<"comment" | "dismissal">();
  const { fix, sendMenu } = useFindingHandOff(review, [finding]);
  const undecided = standing.type === "open" || standing.type === "mission";
  const canComment = undecided && detail.viewer.canComment && detail.state === "open";
  const done = () => setWriting(undefined);

  if (writing === "comment" && canComment)
    return <CommentBox review={review} finding={finding} onDone={done} />;

  return (
    <>
      <FindingDetailsView
        problem={finding.problem}
        suggestion={finding.suggestion}
        rule={finding.rule}
        evidence={
          finding.evidence ? `$ ${finding.evidence.command}\n${finding.evidence.output}` : undefined
        }
        unverifiedReason={finding.unverifiedReason}
        dismissedReason={finding.dismissedReason}
      />
      {writing === "dismissal" && undecided ? (
        <WriteBox
          label="Why dismiss it"
          placeholder="Why isn’t this a problem?"
          sendLabel="Dismiss"
          failure="The finding wasn’t dismissed."
          note={`${review.agent.name} won’t bring it up again`}
          autoFocus
          onCancel={done}
          onSend={async (reason) => {
            await aiReviews.run({
              type: "dismiss-ai-finding",
              reviewId: review.id,
              findingId: finding.id,
              reason,
            });

            announce("Finding dismissed.");
            done();
          }}
        />
      ) : (
        !isClosed(standing) && (
          <FindingActionsView
            title={finding.title}
            missionId={standing.type === "mission" ? standing.entry.mission.id : undefined}
            sendMenu={sendMenu}
            forgeName={forgeCopy(detail.provider).name}
            onFix={fix}
            onComment={canComment ? () => setWriting("comment") : undefined}
            onDismiss={undecided ? () => setWriting("dismissal") : undefined}
          />
        )
      )}
    </>
  );
}

export function FindingRow({
  review,
  finding,
  standing,
  open,
  selected,
  onOpenChange,
  onSelectedChange,
}: ReviewFinding & {
  review: AiReview;
  open: boolean;
  selected: boolean;
  onOpenChange(open: boolean): void;
  onSelectedChange(selected: boolean): void;
}) {
  const { openFile } = useItem();

  return (
    <FindingRowView
      severity={finding.severity}
      title={finding.title}
      place={findingPlace(finding)}
      status={<Status finding={finding} standing={standing} />}
      closed={isClosed(standing)}
      open={open}
      selected={selected}
      onOpenChange={onOpenChange}
      onSelectedChange={standing.type === "open" ? onSelectedChange : undefined}
      onShowPlace={() => openFile({ path: finding.path, findingId: finding.id })}
    >
      <FindingContent review={review} finding={finding} standing={standing} />
    </FindingRowView>
  );
}

export function LineFinding({ review, finding, standing }: ReviewFinding & { review: AiReview }) {
  const { shown, clearShown } = useItem();
  const article = useRef<HTMLElement>(null);

  useEffect(() => {
    if (shown?.findingId !== finding.id || !article.current) return;
    const element = article.current;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry?.contentRect.height) return;
      element.scrollIntoView({ block: "center" });
      element.focus({ preventScroll: true });
      clearShown();
    });

    observer.observe(element);

    return () => observer.disconnect();
  }, [shown, finding.id, clearShown]);

  return (
    <LineFindingView
      ref={article}
      agent={review.agent.name}
      agentIcon={<ReviewerIcon review={review} className="size-4.5" />}
      severity={finding.severity}
      title={finding.title}
      status={<Status finding={finding} standing={standing} />}
    >
      <FindingContent review={review} finding={finding} standing={standing} />
    </LineFindingView>
  );
}
