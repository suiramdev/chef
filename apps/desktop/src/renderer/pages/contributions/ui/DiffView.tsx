import type { AiFinding } from "@chef/domain";
import type { DiffLineAnnotation, FileDiffMetadata, SelectedLineRange } from "@pierre/diffs";
import { FileDiff, type FileDiffOptions } from "@pierre/diffs/react";
import { useTheme } from "next-themes";
import { useMemo, type ReactNode } from "react";

import type { DraftComment } from "../model/review-drafts";
import type { ThreadEntry } from "./ReviewThread";

export type LineNote = {
  threads: ReadonlyArray<ThreadEntry>;
  drafts: ReadonlyArray<DraftComment>;
  findings: ReadonlyArray<AiFinding>;
  writing: boolean;
};

export type DiffNote = DiffLineAnnotation<LineNote>;

export function DiffView({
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
  notes?: DiffNote[];
  renderNote?(note: DiffNote): ReactNode;
  onLine?: (line: number, side: "old" | "new") => void;
}) {
  const { resolvedTheme } = useTheme();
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
      }) satisfies FileDiffOptions<LineNote, undefined>,
    [resolvedTheme, split, excerpt, onLine],
  );

  return (
    <FileDiff<LineNote, undefined>
      fileDiff={diff}
      options={options}
      lineAnnotations={notes}
      renderAnnotation={renderNote}
    />
  );
}
