import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { findPatchLine, patchLines, type PatchLine } from "@chef/client-runtime/patch-lines";
import type { ForgeItemFile } from "@chef/domain";
import { useCallback, useMemo, useState } from "react";

import { useNearViewport } from "../lib/use-near-viewport";
import { useReviewDraftStore, type DraftComment } from "../model/review-drafts";
import { DiffView, type DiffPlace, type DiffSide } from "./DiffView";
import {
  FileLoadingView,
  FileSectionView,
  LargeFileView,
  UnchangedFileView,
} from "./FileSectionView";
import { useItem, type PullRequestDetail } from "./item-context";
import { LineComments, type LineNote } from "./LineComments";
import { LinePicker } from "./LinePicker";
import type { ThreadEntry } from "./ReviewThread";

type Place = { line: number; side: DiffSide };

const noLines: ReadonlyArray<PatchLine> = [];
const placeKey = ({ line, side }: Place): DiffPlace => `${side}:${line}`;

function lineNotes(
  lines: ReadonlyArray<PatchLine>,
  threads: ReadonlyArray<ThreadEntry>,
  drafts: ReadonlyArray<DraftComment>,
  writing: Place | undefined,
): ReadonlyMap<DiffPlace, LineNote> {
  const placed = threads.flatMap((thread) =>
    thread.line === null || thread.outdated
      ? []
      : [{ thread, place: { line: thread.line, side: thread.side } }],
  );

  const places = new Set(
    [...placed.map(({ place }) => place), ...drafts, ...(writing ? [writing] : [])]
      .filter(({ line, side }) => findPatchLine(lines, side, line))
      .map(placeKey),
  );

  return new Map(
    [...places].map((key) => [
      key,
      {
        threads: placed.filter(({ place }) => placeKey(place) === key).map(({ thread }) => thread),
        drafts: drafts.filter((draft) => placeKey(draft) === key),
        writing: writing !== undefined && placeKey(writing) === key,
      },
    ]),
  );
}

function FileChanges({
  file,
  split,
  threads,
  drafts,
  lines,
  writing,
  onWrite,
  pullRequest,
}: {
  file: ForgeItemFile;
  split: boolean;
  threads: ReadonlyArray<ThreadEntry>;
  drafts: ReadonlyArray<DraftComment>;
  lines: ReadonlyArray<PatchLine>;
  writing: Place | undefined;
  onWrite(place: Place | undefined): void;
  pullRequest: PullRequestDetail;
}) {
  const { itemId, detail } = useItem();
  const { patch } = file;
  const { name } = forgeCopy(detail.provider);
  const canComment = detail.viewer.canComment && detail.state === "open";
  const notes = useMemo(
    () => lineNotes(lines, threads, drafts, writing),
    [lines, threads, drafts, writing],
  );

  const places = useMemo(() => [...notes.keys()], [notes]);
  const writeOn = useCallback((line: number, side: DiffSide) => onWrite({ line, side }), [onWrite]);

  if (patch === null) return <LargeFileView url={detail.url} forgeName={name} />;
  if (lines.length === 0)
    return (
      <UnchangedFileView renamed={file.status === "renamed"} originalPath={file.originalPath} />
    );

  function addDraft({ line, side }: Place, body: string) {
    const found = findPatchLine(lines, side, line);

    if (!found) return;
    useReviewDraftStore.getState().commentDrafted(
      itemId,
      {
        path: file.path,
        originalPath: file.originalPath,
        line,
        otherLine:
          found.kind === "context" ? (side === "old" ? found.newNumber : found.oldNumber) : null,
        side,
        headCommit: pullRequest.headCommit,
      },
      body,
    );

    onWrite(undefined);
  }

  return (
    <DiffView
      path={file.path}
      originalPath={file.originalPath}
      status={file.status}
      patch={patch}
      fallback={<LargeFileView url={detail.url} forgeName={name} />}
      split={split}
      notes={places}
      onLine={canComment ? writeOn : undefined}
      renderNote={(line, side) => {
        const note = notes.get(placeKey({ line, side }));

        return (
          note && (
            <LineComments
              note={note}
              line={line}
              onDraft={(body) => addDraft({ line, side }, body)}
              onCancel={() => onWrite(undefined)}
            />
          )
        );
      }}
    />
  );
}

export function FileSection({
  id,
  file,
  open,
  viewed,
  split,
  threads,
  drafts,
  pullRequest,
  onOpenChange,
  onViewedChange,
}: {
  id: string;
  file: ForgeItemFile;
  open: boolean;
  viewed: boolean;
  split: boolean;
  threads: ReadonlyArray<ThreadEntry>;
  drafts: ReadonlyArray<DraftComment>;
  pullRequest: PullRequestDetail;
  onOpenChange(open: boolean): void;
  onViewedChange(viewed: boolean): void;
}) {
  const { detail } = useItem();
  const [section, near] = useNearViewport<HTMLElement>();
  const [writing, setWriting] = useState<Place>();
  const { patch } = file;
  const lines = useMemo(
    () => (patch === null || !near ? noLines : patchLines(patch)),
    [patch, near],
  );

  const oldLines = useMemo(
    () => lines.filter((line) => line.kind !== "added").map((line) => line.oldNumber),
    [lines],
  );

  const newLines = useMemo(
    () => lines.filter((line) => line.kind !== "removed").map((line) => line.newNumber),
    [lines],
  );

  const canComment = detail.viewer.canComment && detail.state === "open" && Boolean(patch);

  return (
    <FileSectionView
      ref={section}
      id={id}
      path={file.path}
      originalPath={file.originalPath}
      additions={file.additions}
      deletions={file.deletions}
      open={open}
      viewed={viewed}
      onOpenChange={onOpenChange}
      onViewedChange={onViewedChange}
      linePicker={
        canComment && (
          <LinePicker
            path={file.path}
            oldLines={oldLines}
            newLines={newLines}
            onPick={(line, side) => {
              onOpenChange(true);
              setWriting({ line, side });
            }}
          />
        )
      }
    >
      {near ? (
        <FileChanges
          file={file}
          split={split}
          threads={threads}
          drafts={drafts}
          lines={lines}
          writing={writing}
          onWrite={setWriting}
          pullRequest={pullRequest}
        />
      ) : (
        <FileLoadingView />
      )}
    </FileSectionView>
  );
}
