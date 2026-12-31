import { forgeCopy } from "@chef/client-runtime/forge-copy";
import type { AiReview, ForgeTimelineEntry } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { useItemMissions, type ItemMission } from "../model/use-item-missions";
import { CompletedAiReview, RunningAiReview, UnfinishedAiReview } from "./AiReviewCard";
import { ReviewNoticeView } from "./AiReviewCardView";
import { CommentCardView, ConversationView, OpenButtonView } from "./ConversationView";
import { useItem } from "./item-context";
import { itemNoun } from "./item-parts";
import { ReviewThread } from "./ReviewThread";
import { MissionEvent, TimelineEvent, VerdictEvent } from "./TimelineEvent";
import { verdictLabels } from "./TimelineEventView";
import { WriteBox } from "./WriteBox";

type Entry =
  | ForgeTimelineEntry
  | { type: "mission"; id: string; createdAt: string; mission: ItemMission }
  | { type: "ai-review"; id: string; createdAt: string; review: AiReview };

function AiReviewEntry({ review }: { review: AiReview }) {
  switch (review.status) {
    case "running":
      return <RunningAiReview review={review} />;
    case "completed":
      return <CompletedAiReview review={review} />;
    case "failed":
    case "stopped":
      return <UnfinishedAiReview review={review} />;
  }
}

function TimelineEntry({ entry }: { entry: Entry }) {
  const { now } = useItem();

  switch (entry.type) {
    case "comment":
      return (
        <CommentCardView
          author={entry.author}
          timestamp={entry.createdAt}
          now={now}
          role={entry.role}
          body={entry.body}
          reactions={entry.reactions}
          empty="This comment is empty."
        />
      );
    case "review":
      return entry.body.trim() ? (
        <CommentCardView
          author={entry.author}
          timestamp={entry.createdAt}
          now={now}
          verb={verdictLabels[entry.verdict]}
          role={null}
          body={entry.body}
        />
      ) : (
        <VerdictEvent entry={entry} />
      );
    case "thread":
      return <ReviewThread thread={entry} />;
    case "event":
      return <TimelineEvent entry={entry} />;
    case "mission":
      return <MissionEvent entry={entry.mission} startedAt={entry.createdAt} />;
    case "ai-review":
      return <AiReviewEntry review={entry.review} />;
  }
}

function OpenButton() {
  const { detail, act, announce } = useItem();
  const [busy, setBusy] = useState(false);
  const open = detail.state === "open";
  const noun = itemNoun(detail);

  async function change() {
    setBusy(true);

    try {
      await act({ type: "set-open", open: !open });
      announce(open ? `Closed the ${noun}.` : `Reopened the ${noun}.`);
    } catch (failure) {
      toast.error(`Couldn’t ${open ? "close" : "reopen"} the ${noun}`, {
        description: userMessage(failure),
      });
    } finally {
      setBusy(false);
    }
  }

  return <OpenButtonView open={open} noun={noun} busy={busy} onClick={() => void change()} />;
}

export function Conversation() {
  const { detail, now, act, announce, aiReviews } = useItem();
  const [latest] = aiReviews.reviews;
  const completed = aiReviews.reviews.find(({ status }) => status === "completed");
  const missionsOf = useItemMissions();
  const { name } = forgeCopy(detail.provider);
  const canReopen = detail.viewer.canEdit && detail.state !== "merged";
  const entries: ReadonlyArray<Entry> = [
    ...detail.timeline,
    ...detail.missions.flatMap(({ missionId, startedAt }) =>
      missionsOf([missionId]).map((mission) => ({
        type: "mission" as const,
        id: missionId,
        createdAt: startedAt,
        mission,
      })),
    ),
    ...new Set([completed, latest]).values().flatMap((review) =>
      review
        ? [
            {
              type: "ai-review" as const,
              id: review.id,
              createdAt: review.endedAt ?? review.createdAt,
              review,
            },
          ]
        : [],
    ),
  ].toSorted((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));

  return (
    <ConversationView
      description={
        <CommentCardView
          author={detail.author}
          timestamp={detail.createdAt}
          now={now}
          role={detail.role}
          body={detail.body}
          reactions={detail.reactions}
          empty="No description provided."
        />
      }
      noun={itemNoun(detail)}
      truncated={detail.timelineTruncated}
      url={detail.url}
      forgeName={name}
      writeBox={
        detail.viewer.canComment ? (
          <WriteBox
            label="Comment"
            placeholder="Leave a comment"
            sendLabel="Comment"
            failure="Your comment wasn’t posted."
            onSend={async (body) => {
              await act({ type: "comment", body });
              announce("Comment sent.");
            }}
          >
            {canReopen && <OpenButton />}
          </WriteBox>
        ) : undefined
      }
    >
      {entries.map((entry) => (
        <TimelineEntry key={`${entry.type}:${entry.id}`} entry={entry} />
      ))}
      {aiReviews.error && (
        <ReviewNoticeView
          problem
        >{`Couldn’t load the AI review. ${aiReviews.error}`}</ReviewNoticeView>
      )}
    </ConversationView>
  );
}
