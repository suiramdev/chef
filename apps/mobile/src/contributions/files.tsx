import { forgeItemTarget } from "@chef/client-runtime/forge-item-id";
import { type PatchLine, patchLines } from "@chef/client-runtime/patch-lines";
import type { ForgeItemDetail, ForgeItemFile } from "@chef/domain";
import { Fragment, useMemo, useState } from "react";

import type { EnvironmentView } from "../model/environments";
import { useRemote } from "../model/remote";
import { allows } from "../model/use-environments";
import { DiffLines } from "../ui/diff-lines";
import { toast } from "../ui/toast";
import { ReviewThread, type Thread } from "./conversation";
import {
  DraftNoteView,
  FileSectionView,
  FilesStatusView,
  FilesView,
  LineCommentView,
  LineNotesView,
  ReviewSheetView,
  type Verdict,
} from "./files-view";
import { changeReview, type ItemActions, type ReviewDraft, useReview, useViewed } from "./forge";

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
      <LineNotesView>
        {said.map((thread) => (
          <ReviewThread key={thread.id} thread={thread} item={item} now={now} showCode={false} />
        ))}
        {mine.map((draft) => (
          <DraftNoteView key={draft.id} body={draft.body} onPress={() => onDraft(draft)} />
        ))}
      </LineNotesView>
    );
  };

  return (
    <FileSectionView
      path={file.path}
      originalPath={file.originalPath}
      additions={file.additions}
      deletions={file.deletions}
      open={open}
      viewed={viewed}
      onToggle={() => setOpen(!open)}
      onViewed={() => {
        setOpen(viewed);
        onViewed();
      }}
    >
      {file.patch ? <DiffLines lines={lines} onLine={onLine} under={notes} /> : undefined}
    </FileSectionView>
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

  if (!remote.value)
    return (
      <FilesStatusView
        state={remote.error ? "failed" : "loading"}
        error={remote.error}
        onRetry={() => void remote.refresh()}
      />
    );

  const { files, truncated } = remote.value;

  if (files.length === 0)
    return <FilesStatusView state="empty" onRetry={() => void remote.refresh()} />;

  const threads = detail.timeline.filter((entry): entry is Thread => entry.type === "thread");
  const reviews = allows(environment, "git") && detail.viewer.canComment && detail.state === "open";

  const saved = editing !== null && drafts.some((draft) => draft.id === editing.id);
  const edit = (draft: ReviewDraft) => {
    setEditing(draft);
    setText(draft.body);
  };

  return (
    <FilesView
      count={files.length}
      viewed={files.filter((file) => viewed.paths.has(file.path)).length}
      reviews={reviews}
      truncated={truncated}
      sheet={
        <LineCommentView
          open={editing !== null}
          line={editing?.line}
          text={text}
          saved={saved}
          onText={setText}
          onClose={() => setEditing(null)}
          onSave={() => {
            if (editing)
              changeReview(itemId, (current) => [
                ...current.filter((draft) => draft.id !== editing.id),
                { ...editing, body: text.trim() },
              ]);

            setEditing(null);
          }}
          onRemove={() => {
            changeReview(itemId, (current) => current.filter((draft) => draft.id !== editing?.id));

            setEditing(null);
          }}
        />
      }
    >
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
    </FilesView>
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
    <ReviewSheetView
      open={open}
      verdict={verdict}
      own={own}
      comments={drafts.length}
      summary={summary}
      sending={item.pending === "review"}
      disabled={empty || item.busy}
      onVerdict={setVerdict}
      onSummary={setSummary}
      onSend={() => void send()}
      onClose={onClose}
    />
  );
}
