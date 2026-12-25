import { findPatchLine, patchLines } from "@chef/client-runtime/patch-lines";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import type { ForgeItemDetail, ForgeReviewVerdict, ForgeTimelineEntry } from "@chef/domain";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { type Colors, themed } from "../lib/theme";
import { Button } from "../ui/controls";
import { DiffLines } from "../ui/diff-lines";
import { Field } from "../ui/field";
import { Icon, type IconName } from "../ui/icon";
import { Note } from "../ui/list";
import { Markdown } from "../ui/markdown";
import { Txt } from "../ui/text";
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

function Line({
  icon,
  tone = "mutedForeground",
  who,
  text,
  time,
}: {
  readonly icon: IconName;
  readonly tone?: keyof Colors;
  readonly who: string | null;
  readonly text: string;
  readonly time: string;
}) {
  const styles = useStyles();

  return (
    <View style={styles.line}>
      <Icon icon={icon} size={16} tone={tone} />
      <Txt variant="small" tone="mutedForeground" style={styles.fill}>
        <Txt variant="label">{who ?? "Someone"}</Txt> {text.trim()} · {time}
      </Txt>
    </View>
  );
}

function Said({
  who,
  role,
  time,
  body,
}: {
  readonly who: string | null;
  readonly role?: string | null;
  readonly time: string;
  readonly body: string;
}) {
  const styles = useStyles();

  return (
    <View style={styles.said}>
      <View style={styles.head}>
        <Txt variant="label" numberOfLines={1} style={styles.shrink}>
          {who ?? "Someone"}
        </Txt>
        <Txt variant="caption" tone="mutedForeground">
          {[role, time].filter(Boolean).join(" · ")}
        </Txt>
      </View>
      {body.trim() ? (
        <Markdown text={body} />
      ) : (
        <Txt variant="small" tone="mutedForeground">
          No description.
        </Txt>
      )}
    </View>
  );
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
  const styles = useStyles();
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
    <View style={styles.thread}>
      <View style={styles.threadHead}>
        <Txt variant="mono" tone="mutedForeground" numberOfLines={1} style={styles.fill}>
          {where}
        </Txt>
        {thread.outdated ? (
          <Txt variant="caption" tone="mutedForeground">
            Outdated
          </Txt>
        ) : null}
        {thread.resolved ? (
          <Button
            label={open ? "Hide" : "Resolved"}
            size="sm"
            tone="ghost"
            onPress={() => setOpen(!open)}
          />
        ) : null}
      </View>
      {open ? (
        <>
          {near.length > 0 ? <DiffLines lines={near} /> : null}
          {thread.comments.map((comment) => (
            <Said
              key={comment.id}
              who={comment.author}
              time={formatCompactRelativeTime(comment.createdAt, now)}
              body={comment.body}
            />
          ))}
          {reply === null ? (
            <View style={styles.actions}>
              {comments ? (
                <Button label="Reply" size="sm" tone="secondary" onPress={() => setReply("")} />
              ) : null}
              {comments && thread.resolvable ? (
                <Button
                  label={thread.resolved ? "Unresolve" : "Resolve"}
                  size="sm"
                  tone="ghost"
                  busy={item.pending === `resolve ${thread.id}`}
                  disabled={item.busy}
                  onPress={() =>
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
                  }
                />
              ) : null}
            </View>
          ) : (
            <View style={styles.reply}>
              <Field area autoFocus value={reply} onChangeText={setReply} placeholder="Reply" />
              <View style={styles.buttons}>
                <Button
                  label="Reply"
                  size="sm"
                  busy={item.pending === `reply ${thread.id}`}
                  disabled={item.busy || !reply.trim()}
                  onPress={() => void send()}
                />
                <Button label="Cancel" size="sm" tone="ghost" onPress={() => setReply(null)} />
              </View>
            </View>
          )}
        </>
      ) : null}
    </View>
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
  const styles = useStyles();
  const [comment, setComment] = useState("");

  return (
    <View style={styles.list}>
      <Said
        who={detail.author}
        role={detail.role}
        time={formatCompactRelativeTime(detail.createdAt, now)}
        body={detail.body}
      />
      {detail.timelineTruncated ? <Note>Older entries are only on the website.</Note> : null}
      {detail.timeline.map((entry) => {
        const time = formatCompactRelativeTime(entry.createdAt, now);

        switch (entry.type) {
          case "comment":
            return (
              <Said
                key={entry.id}
                who={entry.author}
                role={entry.role}
                time={time}
                body={entry.body}
              />
            );
          case "review":
            return (
              <View key={entry.id} style={styles.review}>
                <Line who={entry.author} time={time} {...verdicts[entry.verdict]} />
                {entry.body.trim() ? (
                  <Said who={entry.author} time={time} body={entry.body} />
                ) : null}
              </View>
            );
          case "thread":
            return <ReviewThread key={entry.id} thread={entry} item={item} now={now} />;
          case "event":
            return (
              <Line
                key={entry.id}
                icon={eventIcons[entry.event]}
                who={entry.author}
                text={eventText(entry, detail)}
                time={time}
              />
            );
        }
      })}
      {detail.viewer.canComment ? (
        <View style={styles.write}>
          <Field
            area
            label="Comment"
            value={comment}
            onChangeText={setComment}
            placeholder="Markdown works here"
          />
          <Button
            label="Comment"
            tone="secondary"
            busy={item.pending === "comment"}
            disabled={item.busy || comment.trim() === ""}
            onPress={() =>
              void item
                .act({ type: "comment", body: comment.trim() })
                .then((done) => done && setComment(""))
            }
          />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    list: { gap: 14, paddingTop: 10 },
    fill: { flex: 1, minWidth: 0 },
    shrink: { flexShrink: 1 },
    line: { flexDirection: "row", gap: 10, paddingHorizontal: 16, alignItems: "flex-start" },
    said: { paddingHorizontal: 16, gap: 6, paddingVertical: 4 },
    head: { flexDirection: "row", alignItems: "baseline", gap: 8 },
    review: { gap: 8 },
    thread: {
      marginHorizontal: 16,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      overflow: "hidden",
      paddingBottom: 6,
      gap: 6,
    },
    threadHead: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minHeight: 42,
      paddingHorizontal: 14,
    },
    actions: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingBottom: 6 },
    buttons: { flexDirection: "row", gap: 8 },
    reply: { padding: 12, gap: 10 },
    write: { paddingHorizontal: 16, gap: 10, paddingTop: 6 },
  }),
);
