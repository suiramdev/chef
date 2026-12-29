import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { type Colors, themed } from "../lib/theme";
import { Button } from "../ui/controls";
import { Field } from "../ui/field";
import { Icon, type IconName } from "../ui/icon";
import { Note } from "../ui/list";
import { Markdown } from "../ui/markdown";
import { Txt } from "../ui/text";

export function ConversationLineView({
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

export function CommentView({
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

export function ReviewView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.review}>{children}</View>;
}

export function ReviewThreadView({
  where,
  outdated,
  resolved,
  open,
  code,
  reply,
  replying,
  resolving,
  busy,
  onToggle,
  onReply,
  onResolve,
  onSend,
  children,
}: {
  readonly where: string;
  readonly outdated?: boolean;
  readonly resolved?: boolean;
  readonly open: boolean;
  readonly code?: ReactNode;
  readonly reply: string | null;
  readonly replying?: boolean;
  readonly resolving?: boolean;
  readonly busy?: boolean;
  readonly onToggle: () => void;
  readonly onReply?: (reply: string | null) => void;
  readonly onResolve?: () => void;
  readonly onSend: () => void;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.thread}>
      <View style={styles.threadHead}>
        <Txt variant="mono" tone="mutedForeground" numberOfLines={1} style={styles.fill}>
          {where}
        </Txt>
        {outdated ? (
          <Txt variant="caption" tone="mutedForeground">
            Outdated
          </Txt>
        ) : null}
        {resolved ? (
          <Button label={open ? "Hide" : "Resolved"} size="sm" tone="ghost" onPress={onToggle} />
        ) : null}
      </View>
      {open ? (
        <>
          {code}
          {children}
          {reply === null ? (
            <View style={styles.actions}>
              {onReply ? (
                <Button label="Reply" size="sm" tone="secondary" onPress={() => onReply("")} />
              ) : null}
              {onResolve ? (
                <Button
                  label={resolved ? "Unresolve" : "Resolve"}
                  size="sm"
                  tone="ghost"
                  busy={resolving}
                  disabled={busy}
                  onPress={onResolve}
                />
              ) : null}
            </View>
          ) : (
            <View style={styles.reply}>
              <Field area autoFocus value={reply} onChangeText={onReply} placeholder="Reply" />
              <View style={styles.buttons}>
                <Button
                  label="Reply"
                  size="sm"
                  busy={replying}
                  disabled={busy || !reply.trim()}
                  onPress={onSend}
                />
                <Button label="Cancel" size="sm" tone="ghost" onPress={() => onReply?.(null)} />
              </View>
            </View>
          )}
        </>
      ) : null}
    </View>
  );
}

export function ConversationView({
  description,
  truncated,
  comment,
  sending,
  busy = false,
  onComment,
  onSend,
  children,
}: {
  readonly description: ReactNode;
  readonly truncated?: boolean;
  readonly comment: string;
  readonly sending?: boolean;
  readonly busy?: boolean;
  readonly onComment: (comment: string) => void;
  readonly onSend?: () => void;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.list}>
      {description}
      {truncated ? <Note>Older entries are only on the website.</Note> : null}
      {children}
      {onSend ? (
        <View style={styles.write}>
          <Field
            area
            label="Comment"
            value={comment}
            onChangeText={onComment}
            placeholder="Markdown works here"
          />
          <Button
            label="Comment"
            tone="secondary"
            busy={sending}
            disabled={busy || comment.trim() === ""}
            onPress={onSend}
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
