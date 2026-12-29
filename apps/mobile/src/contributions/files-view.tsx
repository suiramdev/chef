import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import { Button, IconButton, Segmented } from "../ui/controls";
import { LineCount } from "../ui/diff-lines-view";
import { Empty, Loading, Problem } from "../ui/feedback";
import { Field } from "../ui/field";
import { Icon } from "../ui/icon";
import { Note } from "../ui/list";
import { Markdown } from "../ui/markdown";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";

export type Verdict = "comment" | "approve" | "request-changes";

const sendLabels = {
  comment: "Send comments",
  approve: "Approve",
  "request-changes": "Request changes",
} as const satisfies Record<Verdict, string>;

export function LineNotesView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.notes}>{children}</View>;
}

export function DraftNoteView({
  body,
  onPress,
}: {
  readonly body: string;
  readonly onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Edit or remove this comment"
      onPress={onPress}
      style={styles.draft}
    >
      <Txt variant="caption" tone="modified">
        Not sent yet
      </Txt>
      <Markdown text={body} />
    </Pressable>
  );
}

export function FileSectionView({
  path,
  originalPath,
  additions,
  deletions,
  open,
  viewed,
  onToggle,
  onViewed,
  children,
}: {
  readonly path: string;
  readonly originalPath?: string | null;
  readonly additions: number;
  readonly deletions: number;
  readonly open: boolean;
  readonly viewed: boolean;
  readonly onToggle: () => void;
  readonly onViewed: () => void;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.file}>
      <View style={styles.head}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={onToggle}
          style={styles.name}
        >
          <Icon icon={open ? "disclosure" : "forward"} size={16} tone="mutedForeground" />
          <View style={styles.fill}>
            <Txt variant="label" numberOfLines={1}>
              {path.split("/").at(-1)}
            </Txt>
            <Txt variant="caption" tone="mutedForeground" numberOfLines={1} ellipsizeMode="head">
              {originalPath && originalPath !== path ? `${originalPath} → ${path}` : path}
            </Txt>
          </View>
          <LineCount additions={additions} deletions={deletions} />
        </Pressable>
        <IconButton
          icon={viewed ? "checkbox" : "check"}
          label={viewed ? "Mark as not viewed" : "Mark as viewed"}
          ink={viewed ? "added" : "mutedForeground"}
          onPress={onViewed}
        />
      </View>
      {!open
        ? null
        : (children ?? <Note>This diff is too large to show, or the file isn’t text.</Note>)}
    </View>
  );
}

export function FilesStatusView({
  state,
  error,
  onRetry,
}: {
  readonly state: "loading" | "empty" | "failed";
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  if (state === "failed") return <Problem message={error ?? ""} onRetry={onRetry} />;
  if (state === "loading") return <Loading label="Reading the files" />;

  return <Empty icon="files" title="No files changed" />;
}

export function FilesView({
  count,
  viewed,
  reviews,
  truncated,
  sheet,
  children,
}: {
  readonly count: number;
  readonly viewed: number;
  readonly reviews?: boolean;
  readonly truncated?: boolean;
  readonly sheet?: ReactNode;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View>
      <Note>
        {[`${viewed} of ${count} viewed`, reviews ? "Touch a line to comment on it" : null]
          .filter(Boolean)
          .join(" · ")}
      </Note>
      <View style={styles.list}>{children}</View>
      {truncated ? <Note>The rest of the files are only on the website.</Note> : null}
      {sheet}
    </View>
  );
}

export function LineCommentView({
  open,
  line,
  text,
  saved,
  onText,
  onSave,
  onRemove,
  onClose,
}: {
  readonly open: boolean;
  readonly line?: number;
  readonly text: string;
  readonly saved?: boolean;
  readonly onText: (text: string) => void;
  readonly onSave: () => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}) {
  const styles = useStyles();

  return (
    <Sheet
      open={open}
      title={line === undefined ? undefined : `Line ${line}`}
      onClose={onClose}
      footer={
        <>
          <Button
            label={saved ? "Save" : "Add to review"}
            disabled={!text.trim()}
            onPress={onSave}
          />
          {saved ? <Button label="Remove" tone="destructive" onPress={onRemove} /> : null}
        </>
      }
    >
      <View style={styles.form}>
        <Field
          area
          autoFocus
          value={text}
          onChangeText={onText}
          placeholder="Comment on this line"
        />
      </View>
    </Sheet>
  );
}

export function ReviewSheetView({
  open,
  verdict,
  own,
  comments,
  summary,
  sending,
  disabled,
  onVerdict,
  onSummary,
  onSend,
  onClose,
}: {
  readonly open: boolean;
  readonly verdict: Verdict;
  readonly own?: boolean;
  readonly comments: number;
  readonly summary: string;
  readonly sending?: boolean;
  readonly disabled?: boolean;
  readonly onVerdict: (verdict: Verdict) => void;
  readonly onSummary: (summary: string) => void;
  readonly onSend: () => void;
  readonly onClose: () => void;
}) {
  const styles = useStyles();

  return (
    <Sheet
      open={open}
      title="Finish review"
      onClose={onClose}
      footer={
        <Button
          label={sendLabels[own ? "comment" : verdict]}
          busy={sending}
          disabled={disabled}
          onPress={onSend}
        />
      }
    >
      {own ? null : (
        <Segmented
          value={verdict}
          onChange={onVerdict}
          options={[
            { id: "comment", label: "Comment" },
            { id: "approve", label: "Approve" },
            { id: "request-changes", label: "Changes" },
          ]}
        />
      )}
      <View style={styles.form}>
        <Field
          area
          label="Summary"
          value={summary}
          onChangeText={onSummary}
          placeholder="What should the author know?"
          help={
            comments > 0
              ? `${comments === 1 ? "1 line comment goes" : `${comments} line comments go`} with it.`
              : own
                ? "You can’t approve your own work."
                : undefined
          }
        />
      </View>
    </Sheet>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    list: { gap: 10, paddingTop: 10 },
    file: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
    head: { flexDirection: "row", alignItems: "center", paddingRight: 6 },
    name: {
      flex: 1,
      minWidth: 0,
      minHeight: 52,
      paddingLeft: 14,
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
    },
    fill: { flex: 1, minWidth: 0 },
    notes: { paddingVertical: 10, gap: 8, backgroundColor: colors.background },
    draft: {
      marginHorizontal: 16,
      padding: 12,
      gap: 4,
      borderRadius: 14,
      borderWidth: 1,
      borderStyle: "dashed",
      borderColor: colors.border,
    },
    form: { paddingHorizontal: 16, paddingTop: 6 },
  }),
);
