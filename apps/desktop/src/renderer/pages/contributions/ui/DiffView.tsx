import type { DiffLineAnnotation, FileDiffMetadata, SelectedLineRange } from "@pierre/diffs";
import { FileDiff, type FileDiffOptions } from "@pierre/diffs/react";
import { useTheme } from "next-themes";
import { useMemo, type ReactNode } from "react";

import { parseFilePatch, patchExcerpt } from "../lib/patch";

export type DiffSide = "old" | "new";

export type DiffPlace = `${DiffSide}:${number}`;

const excerptLines = 4;

function annotationAt(place: DiffPlace): DiffLineAnnotation<undefined> {
  const [side, line] = place.split(":");

  return { side: side === "old" ? "deletions" : "additions", lineNumber: Number(line) };
}

function Diff({
  diff,
  split = false,
  excerpt = false,
  notes,
  renderNote,
  onLine,
}: {
  diff: FileDiffMetadata;
  split?: boolean;
  excerpt?: boolean;
  notes?: ReadonlyArray<DiffPlace>;
  renderNote?(line: number, side: DiffSide): ReactNode;
  onLine?: (line: number, side: DiffSide) => void;
}) {
  const { resolvedTheme } = useTheme();
  const annotations = useMemo(() => notes?.map(annotationAt), [notes]);
  const options = useMemo(
    () =>
      ({
        theme: { dark: "pierre-dark", light: "pierre-light" },
        themeType: resolvedTheme === "dark" ? "dark" : "light",
        diffStyle: split ? "split" : "unified",
        diffIndicators: "classic",
        overflow: "wrap",
        hunkSeparators: excerpt ? "simple" : "metadata",
        disableFileHeader: true,
        enableGutterUtility: onLine !== undefined,
        onGutterUtilityClick: onLine
          ? ({ end, endSide, side }: SelectedLineRange) =>
              onLine(end, (endSide ?? side) === "deletions" ? "old" : "new")
          : undefined,
      }) satisfies FileDiffOptions<undefined, undefined>,
    [resolvedTheme, split, excerpt, onLine],
  );

  return (
    <FileDiff<undefined, undefined>
      fileDiff={diff}
      options={options}
      lineAnnotations={annotations}
      renderAnnotation={
        renderNote &&
        (({ side, lineNumber }) => renderNote(lineNumber, side === "deletions" ? "old" : "new"))
      }
    />
  );
}

export function DiffView({
  path,
  originalPath = null,
  status = "modified",
  patch,
  fallback,
  split,
  excerpt,
  notes,
  renderNote,
  onLine,
}: {
  path: string;
  originalPath?: string | null;
  status?: "added" | "modified" | "deleted" | "renamed";
  patch: string;
  fallback?: ReactNode;
  split?: boolean;
  excerpt?: boolean;
  notes?: ReadonlyArray<DiffPlace>;
  renderNote?(line: number, side: DiffSide): ReactNode;
  onLine?: (line: number, side: DiffSide) => void;
}) {
  const diff = useMemo(
    () => parseFilePatch({ path, originalPath, status }, patch),
    [path, originalPath, status, patch],
  );

  return diff ? (
    <Diff
      diff={diff}
      split={split}
      excerpt={excerpt}
      notes={notes}
      renderNote={renderNote}
      onLine={onLine}
    />
  ) : (
    fallback
  );
}

export function DiffExcerpt({ path, hunk }: { path: string; hunk: string }) {
  const diff = useMemo(() => {
    const excerpt = patchExcerpt(hunk, excerptLines);

    return excerpt
      ? parseFilePatch({ path, originalPath: null, status: "modified" }, excerpt)
      : undefined;
  }, [path, hunk]);

  return diff ? (
    <div role="region" aria-label={`Lines of ${path}`} className="border-b">
      <Diff diff={diff} excerpt />
    </div>
  ) : null;
}
