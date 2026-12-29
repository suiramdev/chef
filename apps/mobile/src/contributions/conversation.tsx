import { findPatchLine, patchLines } from "@chef/client-runtime/patch-lines";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import type { ForgeItemDetail, ForgeReviewVerdict, ForgeTimelineEntry } from "@chef/domain";
import { useState } from "react";

import type { Colors } from "../lib/theme";
import { DiffLines } from "../ui/diff-lines";
import type { IconName } from "../ui/icon";
import {
  CommentView,
  ConversationLineView,
  ConversationView,
  ReviewThreadView,
  ReviewView,
} from "./conversation-view";
import type { ItemActions } from "./forge";

type Event = Extract<ForgeTimelineEntry, { type: "event" }>;

export type Thread = Extract<ForgeTimelineEntry, { type: "thread" }>;

const eventIcons = {
  committed: "git-commit",
  labeled: "skill",
  unlabeled: "skill",
  assigned: "agent",
  unassigned: "agent",
  "review-requested": "message-done",
  closed: "failed",
  reopened: "issue",
  merged: "git-merge",
  ready: "done",
  draft: "edit",
  "force-pushed": "git-push",
  renamed: "edit",
  milestoned: "star",
  referenced: "forward",
  note: "info",
} as const satisfies Record<Event["event"], IconName>;

const verdicts: Record<ForgeReviewVerdict, { icon: IconName; tone: keyof Colors; text: string }> = {
  approved: { icon: "done", tone: "added", text: "approved these changes" },
  "changes-requested": { icon: "failed", tone: "removed", text: "requested changes" },
  commented: { icon: "chat", tone: "mutedForeground", text: "reviewed" },
  dismissed: {
    icon: "stop-circle",
    tone: "mutedForeground",
    text: "left a review that was dismissed",
  },
};

function eventText(
  { event, detail, label, author, id }: Event,
  { provider, viewer }: ForgeItemDetail,
): string {
  const who = detail === viewer.name ? "you" : (detail ?? "someone");

  switch (event) {
    case "committed":
      return provider === "github"
        ? `pushed ${id.slice(0, 7)} ${detail ?? ""}`
        : `pushed ${detail ?? "new commits"}`;
    case "labeled":
      return `added the label ${label?.name ?? detail ?? ""}`;
    case "unlabeled":
      return `removed the label ${label?.name ?? detail ?? ""}`;
    case "assigned":
      return detail !== null && detail === author ? "took this on" : `assigned ${who}`;
    case "unassigned":
      return `unassigned ${who}`;
    case "review-requested":
      return `asked ${who} to review`;
    case "closed":
      return `closed this ${detail ?? ""}`;
    case "reopened":
      return `reopened this ${detail ?? ""}`;
    case "merged":
      return provider === "github" && detail ? `merged this into ${detail}` : "merged this";
    case "ready":
      return "marked this as ready for review";
    case "draft":
      return "turned this back into a draft";
    case "force-pushed":
      return `force-pushed ${detail ?? "the branch"}`;
    case "renamed":
      return `changed the title to ${detail ?? ""}`;
    case "milestoned":
      return `added this to ${detail ?? "a milestone"}`;
    case "referenced":
      return `mentioned this in ${detail ?? "another item"}`;
    case "note":
      return detail ?? "updated this";
  }
}

export function ReviewThread({
  thread,
  item,
  now,
  showCode = true,
}: {
  readonly thread: Thread;
  readonly item: ItemActions;
  readonly now: number;
  readonly showCode?: boolean;
}) {
  const [open, setOpen] = useState(!thread.resolved);
  const [reply, setReply] = useState<string | null>(null);
  const comments = item.detail?.viewer.canComment ?? false;
  const lines = showCode && thread.diff ? patchLines(thread.diff) : [];
  const target = thread.line === null ? undefined : findPatchLine(lines, thread.side, thread.line);
  const at = target ? lines.indexOf(target) : lines.length - 1;
  const near = lines.slice(Math.max(0, at - 3), at + 1);
  const where = thread.path
    ? `${thread.path}${thread.line === null ? "" : `:${thread.line}`}`
    : "Discussion";

  const send = async () => {
    if (!reply?.trim()) return;
    const done = await item.act(
      { type: "reply", threadId: thread.id, body: reply.trim() },
      `reply ${thread.id}`,
    );

    if (done) setReply(null);
  };

  return (
    <ReviewThreadView
      where={where}
      outdated={thread.outdated}
      resolved={thread.resolved}
      open={open}
      code={near.length > 0 ? <DiffLines lines={near} /> : null}
      reply={reply}
      replying={item.pending === `reply ${thread.id}`}
      resolving={item.pending === `resolve ${thread.id}`}
      busy={item.busy}
      onToggle={() => setOpen(!open)}
      onReply={comments || reply !== null ? setReply : undefined}
      onResolve={
        comments && thread.resolvable
          ? () =>
              void item
                .act(
                  {
                    type: "resolve-thread",
                    threadId: thread.id,
                    resolved: !thread.resolved,
                  },
                  `resolve ${thread.id}`,
                )
                .then((done) => done && !thread.resolved && setOpen(false))
          : undefined
      }
      onSend={() => void send()}
    >
      {thread.comments.map((comment) => (
        <CommentView
          key={comment.id}
          who={comment.author}
          time={formatCompactRelativeTime(comment.createdAt, now)}
          body={comment.body}
        />
      ))}
    </ReviewThreadView>
  );
}

export function Conversation({
  detail,
  item,
  now,
}: {
  readonly detail: ForgeItemDetail;
  readonly item: ItemActions;
  readonly now: number;
}) {
  const [comment, setComment] = useState("");

  return (
    <ConversationView
      description={
        <CommentView
          who={detail.author}
          role={detail.role}
          time={formatCompactRelativeTime(detail.createdAt, now)}
          body={detail.body}
        />
      }
      truncated={detail.timelineTruncated}
      comment={comment}
      sending={item.pending === "comment"}
      busy={item.busy}
      onComment={setComment}
      onSend={
        detail.viewer.canComment
          ? () =>
              void item
                .act({ type: "comment", body: comment.trim() })
                .then((done) => done && setComment(""))
          : undefined
      }
    >
      {detail.timeline.map((entry) => {
        const time = formatCompactRelativeTime(entry.createdAt, now);

        switch (entry.type) {
          case "comment":
            return (
              <CommentView
                key={entry.id}
                who={entry.author}
                role={entry.role}
                time={time}
                body={entry.body}
              />
            );
          case "review":
            return (
              <ReviewView key={entry.id}>
                <ConversationLineView who={entry.author} time={time} {...verdicts[entry.verdict]} />
                {entry.body.trim() ? (
                  <CommentView who={entry.author} time={time} body={entry.body} />
                ) : null}
              </ReviewView>
            );
          case "thread":
            return <ReviewThread key={entry.id} thread={entry} item={item} now={now} />;
          case "event":
            return (
              <ConversationLineView
                key={entry.id}
                icon={eventIcons[entry.event]}
                who={entry.author}
                text={eventText(entry, detail)}
                time={time}
              />
            );
        }
      })}
    </ConversationView>
  );
}
