import type { AiFinding, ForgeItemFile } from "@chef/domain";
import { Checkbox } from "@chef/ui/components/checkbox";
import { Label } from "@chef/ui/components/label";
import { Skeleton } from "@chef/ui/components/skeleton";
import { IconForward } from "@pixilui/icons/react/forward";
import { useCallback, useId, useMemo, useState } from "react";

import { forgeCopy } from "../../../shared/lib/forge-copy";
import { findingLine } from "../lib/ai-review";
import { findPatchLine, parseFilePatch, patchLines, type PatchLine } from "../lib/patch";
import { useNearViewport } from "../lib/use-near-viewport";
import { useReviewDraftStore, type DraftComment } from "../model/review-drafts";
import { DiffView, type DiffNote } from "./DiffView";
import { useItem, type PullRequestDetail } from "./item-context";
import { LineCounts } from "./item-parts";
import { LineComments } from "./LineComments";
import { LinePicker } from "./LinePicker";
import type { ThreadEntry } from "./ReviewThread";

type Place = { line: number; side: "old" | "new" };

const noLines: ReadonlyArray<PatchLine> = [];
const placeKey = ({ line, side }: Place) => `${side}:${line}`;

function lineNotes(
  lines: ReadonlyArray<PatchLine>,
  threads: ReadonlyArray<ThreadEntry>,
  drafts: ReadonlyArray<DraftComment>,
  findings: ReadonlyArray<AiFinding>,
  writing: Place | undefined,
): DiffNote[] {
  const placed = threads.flatMap((thread) =>
    thread.line === null || thread.outdated
      ? []
      : [{ thread, place: { line: thread.line, side: thread.side } }],
  );

  const found = findings.flatMap((finding) => {
    const line = findingLine(lines, finding);

    return line ? [{ finding, place: { line: line.newNumber, side: "new" as const } }] : [];
  });

  const places = new Map(
    [
      ...placed.map(({ place }) => place),
      ...found.map(({ place }) => place),
      ...drafts,
      ...(writing ? [writing] : []),
    ]
      .filter(({ line, side }) => findPatchLine(lines, side, line))
      .map((place) => [placeKey(place), place]),
  );

  return [...places].map(([key, { line, side }]) => ({
    side: side === "old" ? "deletions" : "additions",
    lineNumber: line,
    metadata: {
      threads: placed.filter(({ place }) => placeKey(place) === key).map(({ thread }) => thread),
      drafts: drafts.filter((draft) => placeKey(draft) === key),
      findings: found.filter(({ place }) => placeKey(place) === key).map(({ finding }) => finding),
      writing: writing !== undefined && placeKey(writing) === key,
    },
  }));
}

function FileChanges({
  file,
  split,
  threads,
  drafts,
  findings,
  reviewId,
  lines,
  writing,
  onWrite,
  pullRequest,
}: {
  file: ForgeItemFile;
  split: boolean;
  threads: ReadonlyArray<ThreadEntry>;
  drafts: ReadonlyArray<DraftComment>;
  findings: ReadonlyArray<AiFinding>;
  reviewId: string | undefined;
  lines: ReadonlyArray<PatchLine>;
  writing: Place | undefined;
  onWrite(place: Place | undefined): void;
  pullRequest: PullRequestDetail;
}) {
  const { itemId, detail } = useItem();
  const { patch } = file;
  const { name } = forgeCopy(detail.provider);
  const canComment = detail.viewer.canComment && detail.state === "open";
  const diff = useMemo(
    () => (patch === null || lines.length === 0 ? undefined : parseFilePatch(file, patch)),
    [file, patch, lines],
  );

  const notes = useMemo(
    () => lineNotes(lines, threads, drafts, findings, writing),
    [lines, threads, drafts, findings, writing],
  );

  const writeOn = useCallback(
    (line: number, side: Place["side"]) => onWrite({ line, side }),
    [onWrite],
  );

  if (!diff)
    return (
      <p className="px-4 py-3 text-sm text-muted-foreground">
        {patch !== null && lines.length === 0 ? (
          file.status === "renamed" ? (
            `Renamed from ${file.originalPath ?? "another path"} without other changes.`
          ) : (
            "No content changes."
          )
        ) : (
          <>
            {"This file is too large to show here. "}
            <a
              href={detail.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline underline-offset-4"
            >
              {`Open it on ${name}`}
            </a>
          </>
        )}
      </p>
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
      diff={diff}
      split={split}
      notes={notes}
      onLine={canComment ? writeOn : undefined}
      renderNote={({ side, lineNumber, metadata }) => (
        <LineComments
          note={metadata}
          line={lineNumber}
          reviewId={reviewId}
          onDraft={(body) =>
            addDraft({ line: lineNumber, side: side === "deletions" ? "old" : "new" }, body)
          }
          onCancel={() => onWrite(undefined)}
        />
      )}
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
  findings,
  reviewId,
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
  findings: ReadonlyArray<AiFinding>;
  reviewId: string | undefined;
  pullRequest: PullRequestDetail;
  onOpenChange(open: boolean): void;
  onViewedChange(viewed: boolean): void;
}) {
  const { detail } = useItem();
  const checkbox = useId();
  const [section, near] = useNearViewport<HTMLElement>();
  const [writing, setWriting] = useState<Place>();
  const { patch } = file;
  const lines = useMemo(
    () => (patch === null || !near ? noLines : patchLines(patch)),
    [patch, near],
  );

  const canComment = detail.viewer.canComment && detail.state === "open" && Boolean(patch);

  return (
    <section
      ref={section}
      id={id}
      aria-label={file.path}
      className="min-w-0 scroll-mt-4 overflow-hidden rounded-xl border"
    >
      <header className="flex min-w-0 items-center gap-2 px-3 py-2">
        <button
          type="button"
          aria-expanded={open}
          data-file-toggle
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md py-1 text-start outline-none focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => onOpenChange(!open)}
        >
          <IconForward aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-mono text-xs">
            {file.originalPath && file.originalPath !== file.path && (
              <span className="text-muted-foreground">{`${file.originalPath} → `}</span>
            )}
            {file.path}
          </span>
          <LineCounts additions={file.additions} deletions={file.deletions} />
        </button>
        {canComment && (
          <LinePicker
            path={file.path}
            lines={lines}
            onPick={(line, side) => {
              onOpenChange(true);
              setWriting({ line, side });
            }}
          />
        )}
        <span className="flex shrink-0 items-center gap-2 ps-1">
          <Checkbox
            id={checkbox}
            checked={viewed}
            aria-label={`Viewed ${file.path}`}
            onCheckedChange={onViewedChange}
          />
          <Label htmlFor={checkbox}>Viewed</Label>
        </span>
      </header>
      {open && (
        <div className="min-w-0 border-t">
          {near ? (
            <FileChanges
              file={file}
              split={split}
              threads={threads}
              drafts={drafts}
              findings={findings}
              reviewId={reviewId}
              lines={lines}
              writing={writing}
              onWrite={setWriting}
              pullRequest={pullRequest}
            />
          ) : (
            <Skeleton className="m-4 h-24" />
          )}
        </div>
      )}
    </section>
  );
}
