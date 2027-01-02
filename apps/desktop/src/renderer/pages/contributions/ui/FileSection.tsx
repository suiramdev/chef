import { forgeCopy } from "@chef/client-runtime/forge-copy";
import type { AiReview, ForgeItemFile } from "@chef/domain";
import { findPatchLine, patchLines, type PatchLine } from "@chef/domain/patch-lines";
import { useCallback, useMemo, useState } from "react";

import { findingLine } from "../lib/ai-review";
import { useNearViewport } from "../lib/use-near-viewport";
import { useReviewDraftStore, type DraftComment } from "../model/review-drafts";
import type { ReviewFinding } from "../model/use-review-findings";
import { DiffView, type DiffPlace, type DiffSide } from "./DiffView";
import {
  FileLoadingView,
  FileSectionView,
  LargeFileView,
  UnchangedFileView,
} from "./FileSectionView";
import { LineFinding } from "./Finding";
import { useItem, type PullRequestDetail } from "./item-context";
import { LineComments, type LineNote } from "./LineComments";
import { LineCommentsView } from "./LineCommentsView";
import { LinePicker } from "./LinePicker";
import type { ThreadEntry } from "./ReviewThread";

export type Place = { line: number; side: DiffSide };

type PlacedFinding = { item: ReviewFinding; place: Place | undefined };

const noLines: ReadonlyArray<PatchLine> = [];
const placeKey = ({ line, side }: Place): DiffPlace => `${side}:${line}`;

function lineNotes(
  lines: ReadonlyArray<PatchLine>,
  threads: ReadonlyArray<ThreadEntry>,
  drafts: ReadonlyArray<DraftComment>,
  findings: ReadonlyArray<PlacedFinding>,
  writing: Place | undefined,
): ReadonlyMap<DiffPlace, LineNote> {
  const placed = threads.flatMap((thread) =>
    thread.line === null || thread.outdated
      ? []
      : [{ thread, place: { line: thread.line, side: thread.side } }],
  );

  const places = new Set(
    [
      ...placed.map(({ place }) => place),
      ...drafts,
      ...findings.flatMap(({ place }) => place ?? []),
      ...(writing ? [writing] : []),
    ]
      .filter(({ line, side }) => findPatchLine(lines, side, line))
      .map(placeKey),
  );

  return new Map(
    [...places].map((key) => [
      key,
      {
        threads: placed.filter(({ place }) => placeKey(place) === key).map(({ thread }) => thread),
        drafts: drafts.filter((draft) => placeKey(draft) === key),
        findings: findings.flatMap(({ item, place }) =>
          place && placeKey(place) === key ? [item] : [],
        ),
        writing: writing !== undefined && placeKey(writing) === key,
      },
    ]),
  );
}

export function FileChanges({
  file,
  split,
  excerpt = false,
  canComment,
  threads,
  drafts,
  review,
  findings,
  lines,
  writing,
  onWrite,
  pullRequest,
}: {
  file: ForgeItemFile;
  split: boolean;
  excerpt?: boolean;
  canComment: boolean;
  threads: ReadonlyArray<ThreadEntry>;
  drafts: ReadonlyArray<DraftComment>;
  review: AiReview | undefined;
  findings: ReadonlyArray<ReviewFinding>;
  lines: ReadonlyArray<PatchLine>;
  writing: Place | undefined;
  onWrite(place: Place | undefined): void;
  pullRequest: PullRequestDetail;
}) {
  const { itemId, detail } = useItem();
  const { patch } = file;
  const { name } = forgeCopy(detail.provider);
  const placed = useMemo(
    () =>
      findings.map((item): PlacedFinding => {
        const line = findingLine(lines, item.finding);

        return { item, place: line && { line: line.newNumber, side: "new" } };
      }),
    [lines, findings],
  );

  const notes = useMemo(
    () => lineNotes(lines, threads, drafts, placed, writing),
    [lines, threads, drafts, placed, writing],
  );

  const places = useMemo(() => [...notes.keys()], [notes]);
  const writeOn = useCallback((line: number, side: DiffSide) => onWrite({ line, side }), [onWrite]);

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
        findingId: null,
      },
      body,
    );

    onWrite(undefined);
  }

  const outside = excerpt ? [] : placed.filter(({ place }) => !place);
  const diff =
    patch === null ? (
      <LargeFileView url={detail.url} forgeName={name} />
    ) : lines.length === 0 ? (
      <UnchangedFileView renamed={file.status === "renamed"} originalPath={file.originalPath} />
    ) : (
      <DiffView
        path={file.path}
        originalPath={file.originalPath}
        status={file.status}
        patch={patch}
        fallback={<LargeFileView url={detail.url} forgeName={name} />}
        split={split}
        excerpt={excerpt}
        notes={places}
        onLine={canComment ? writeOn : undefined}
        renderNote={(line, side) => {
          const note = notes.get(placeKey({ line, side }));

          return (
            note && (
              <LineComments
                review={review}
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

  return (
    <>
      {review && outside.length > 0 && (
        <LineCommentsView>
          {outside.map(({ item }) => (
            <LineFinding
              key={item.finding.id}
              review={review}
              finding={item.finding}
              standing={item.standing}
            />
          ))}
        </LineCommentsView>
      )}
      {diff}
    </>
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
  review,
  findings,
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
  review: AiReview | undefined;
  findings: ReadonlyArray<ReviewFinding>;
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
          review={review}
          findings={findings}
          canComment={canComment}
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
