import { forgeItemTarget } from "@chef/client-runtime/forge-item-id";
import { type PatchLine, patchLines } from "@chef/client-runtime/patch-lines";
import type { ForgeItemDetail, ForgeItemFile } from "@chef/domain";
import { Fragment, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import type { EnvironmentView } from "../model/environments";
import { useRemote } from "../model/remote";
import { allows } from "../model/use-environments";
import { Button, IconButton, Segmented } from "../ui/controls";
import { DiffLines, LineCount } from "../ui/diff-lines";
import { Empty, Loading, Problem } from "../ui/feedback";
import { Field } from "../ui/field";
import { Icon } from "../ui/icon";
import { Note } from "../ui/list";
import { Markdown } from "../ui/markdown";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";
import { toast } from "../ui/toast";
import { ReviewThread, type Thread } from "./conversation";
import { changeReview, type ItemActions, type ReviewDraft, useReview, useViewed } from "./forge";

type Verdict = "comment" | "approve" | "request-changes";

const automaticLines = 300;

const isOn = (note: Pick<ReviewDraft, "side" | "line">, line: PatchLine) =>
  note.side === "old"
    ? line.kind !== "added" && line.oldNumber === note.line
    : line.kind !== "removed" && line.newNumber === note.line;

function FileSection({
  file,
  threads,
  drafts,
  item,
  now,
  viewed,
  onViewed,
  onLine,
  onDraft,
}: {
  readonly file: ForgeItemFile;
  readonly threads: ReadonlyArray<Thread>;
  readonly drafts: ReadonlyArray<ReviewDraft>;
  readonly item: ItemActions;
  readonly now: number;
  readonly viewed: boolean;
  readonly onViewed: () => void;
  readonly onLine?: (line: PatchLine) => void;
  readonly onDraft: (draft: ReviewDraft) => void;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(!viewed && file.additions + file.deletions <= automaticLines);

  const lines = useMemo(() => (open && file.patch ? patchLines(file.patch) : []), [file, open]);
  const notes = (line: PatchLine) => {
    const said = threads.filter(
      (thread) =>
        thread.line !== null &&
        !thread.outdated &&
        isOn({ side: thread.side, line: thread.line }, line),
    );

    const mine = drafts.filter((draft) => isOn(draft, line));

    if (said.length + mine.length === 0) return null;

    return (
      <View style={styles.notes}>
        {said.map((thread) => (
          <ReviewThread key={thread.id} thread={thread} item={item} now={now} showCode={false} />
        ))}
        {mine.map((draft) => (
          <Pressable
            key={draft.id}
            accessibilityRole="button"
            accessibilityHint="Edit or remove this comment"
            onPress={() => onDraft(draft)}
            style={styles.draft}
          >
            <Txt variant="caption" tone="modified">
              Not sent yet
            </Txt>
            <Markdown text={draft.body} />
          </Pressable>
        ))}
      </View>
    );
  };

  return (
    <View style={styles.file}>
      <View style={styles.head}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)}
          style={styles.name}
        >
          <Icon icon={open ? "disclosure" : "forward"} size={16} tone="mutedForeground" />
          <View style={styles.fill}>
            <Txt variant="label" numberOfLines={1}>
              {file.path.split("/").at(-1)}
            </Txt>
            <Txt variant="caption" tone="mutedForeground" numberOfLines={1} ellipsizeMode="head">
              {file.originalPath && file.originalPath !== file.path
                ? `${file.originalPath} → ${file.path}`
                : file.path}
            </Txt>
          </View>
          <LineCount additions={file.additions} deletions={file.deletions} />
        </Pressable>
        <IconButton
          icon={viewed ? "checkbox" : "check"}
          label={viewed ? "Mark as not viewed" : "Mark as viewed"}
          ink={viewed ? "added" : "mutedForeground"}
          onPress={() => {
            setOpen(viewed);
            onViewed();
          }}
        />
      </View>
      {!open ? null : file.patch ? (
        <DiffLines lines={lines} onLine={onLine} under={notes} />
      ) : (
        <Note>This diff is too large to show, or the file isn’t text.</Note>
      )}
    </View>
  );
}

export function Files({
  environment,
  detail,
  pullRequest,
  item,
  itemId,
  now,
}: {
  readonly environment: EnvironmentView;
  readonly detail: ForgeItemDetail;
  readonly pullRequest: NonNullable<ForgeItemDetail["pullRequest"]>;
  readonly item: ItemActions;
  readonly itemId: string;
  readonly now: number;
}) {
  const styles = useStyles();
  const drafts = useReview(itemId);
  const viewed = useViewed(itemId);
  const [editing, setEditing] = useState<ReviewDraft | null>(null);
  const [text, setText] = useState("");
  const remote = useRemote(
    environment.key,
    { type: "forge-item-files", item: forgeItemTarget(detail) },
    "forge-item-files",
    { timeoutMs: 60_000, refreshOn: pullRequest.headCommit },
  );

  if (remote.error && !remote.value)
    return <Problem message={remote.error} onRetry={() => void remote.refresh()} />;

  if (!remote.value) return <Loading label="Reading the files" />;
  const { files, truncated } = remote.value;

  if (files.length === 0) return <Empty icon="files" title="No files changed" />;

  const threads = detail.timeline.filter((entry): entry is Thread => entry.type === "thread");
  const reviews = allows(environment, "git") && detail.viewer.canComment && detail.state === "open";

  const saved = editing !== null && drafts.some((draft) => draft.id === editing.id);
  const edit = (draft: ReviewDraft) => {
    setEditing(draft);
    setText(draft.body);
  };

  return (
    <View>
      <Note>
        {[
          `${files.filter((file) => viewed.paths.has(file.path)).length} of ${files.length} viewed`,
          reviews ? "Touch a line to comment on it" : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </Note>
      <View style={styles.list}>
        {files.map((file) => (
          <Fragment key={file.path}>
            <FileSection
              file={file}
              threads={threads.filter((thread) => thread.path === file.path)}
              drafts={drafts.filter((draft) => draft.path === file.path)}
              item={item}
              now={now}
              viewed={viewed.paths.has(file.path)}
              onViewed={() => viewed.toggle(file.path)}
              onDraft={edit}
              onLine={
                reviews
                  ? (line) =>
                      edit({
                        id: globalThis.crypto.randomUUID(),
                        headCommit: pullRequest.headCommit,
                        path: file.path,
                        originalPath: file.originalPath,
                        side: line.kind === "removed" ? "old" : "new",
                        line: line.kind === "removed" ? line.oldNumber : line.newNumber,
                        otherLine: line.kind === "context" ? line.oldNumber : null,
                        body: "",
                      })
                  : undefined
              }
            />
          </Fragment>
        ))}
      </View>
      {truncated ? <Note>The rest of the files are only on the website.</Note> : null}
      <Sheet
        open={editing !== null}
        title={editing ? `Line ${editing.line}` : undefined}
        onClose={() => setEditing(null)}
        footer={
          <>
            <Button
              label={saved ? "Save" : "Add to review"}
              disabled={!text.trim()}
              onPress={() => {
                if (editing)
                  changeReview(itemId, (current) => [
                    ...current.filter((draft) => draft.id !== editing.id),
                    { ...editing, body: text.trim() },
                  ]);

                setEditing(null);
              }}
            />
            {saved ? (
              <Button
                label="Remove"
                tone="destructive"
                onPress={() => {
                  changeReview(itemId, (current) =>
                    current.filter((draft) => draft.id !== editing?.id),
                  );

                  setEditing(null);
                }}
              />
            ) : null}
          </>
        }
      >
        <View style={styles.form}>
          <Field
            area
            autoFocus
            value={text}
            onChangeText={setText}
            placeholder="Comment on this line"
          />
        </View>
      </Sheet>
    </View>
  );
}

export function ReviewSheet({
  open,
  onClose,
  detail,
  headCommit,
  item,
  itemId,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly detail: ForgeItemDetail;
  readonly headCommit: string;
  readonly item: ItemActions;
  readonly itemId: string;
}) {
  const styles = useStyles();
  const drafts = useReview(itemId);
  const [verdict, setVerdict] = useState<Verdict>("comment");
  const [summary, setSummary] = useState("");
  const own = detail.author === detail.viewer.name;
  const chosen = own ? "comment" : verdict;
  const empty = chosen !== "approve" && drafts.length === 0 && summary.trim() === "";

  const send = async () => {
    const [first, ...others] = new Set(drafts.map((draft) => draft.headCommit));
    const done = await item.act({
      type: "review",
      verdict: chosen,
      body: summary.trim(),
      headCommit: first && others.length === 0 ? first : headCommit,
      comments: drafts.map(({ path, originalPath, line, otherLine, side, body }) => ({
        path,
        originalPath,
        line,
        otherLine,
        side,
        body,
      })),
    });

    if (!done) return;
    changeReview(itemId, () => []);
    setSummary("");
    onClose();
    toast("Review sent");
  };

  return (
    <Sheet
      open={open}
      title="Finish review"
      onClose={onClose}
      footer={
        <Button
          label={
            { comment: "Send comments", approve: "Approve", "request-changes": "Request changes" }[
              chosen
            ]
          }
          busy={item.pending === "review"}
          disabled={empty || item.busy}
          onPress={() => void send()}
        />
      }
    >
      {own ? null : (
        <Segmented
          value={verdict}
          onChange={setVerdict}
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
          onChangeText={setSummary}
          placeholder="What should the author know?"
          help={
            drafts.length > 0
              ? `${drafts.length === 1 ? "1 line comment goes" : `${drafts.length} line comments go`} with it.`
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
