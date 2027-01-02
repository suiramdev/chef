import type { ChangedFile } from "@chef/domain";
import type { DiffFileInput, FileDiffOptions } from "@pierre/diffs";
import { File, MultiFileDiff } from "@pierre/diffs/react";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useRef, useState } from "react";

export function FileDiffViewer({
  path,
  originalPath,
  status,
  original,
  modified,
}: {
  path: string;
  originalPath: string | null;
  status: ChangedFile["status"];
  original: string;
  modified: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const { resolvedTheme } = useTheme();
  const files = useMemo<DiffFileInput>(() => {
    const oldFile = { name: originalPath ?? path, contents: original };
    const newFile = { name: path, contents: modified };

    if (status === "added" || status === "untracked") return { oldFile: null, newFile };
    if (status === "deleted") return { oldFile, newFile: null };

    return { oldFile, newFile };
  }, [status, originalPath, path, original, modified]);

  const unchangedFile = original === modified ? files.newFile : null;
  const options = useMemo(
    () =>
      ({
        theme: { dark: "pierre-dark", light: "pierre-light" },
        themeType: resolvedTheme === "dark" ? "dark" : "light",
        diffStyle: wide ? "split" : "unified",
        diffIndicators: "classic",
        overflow: "wrap",
        disableFileHeader: true,
      }) satisfies FileDiffOptions<undefined, undefined>,
    [resolvedTheme, wide],
  );

  useEffect(() => {
    const element = host.current;

    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWide(entry.contentRect.width >= 640);
    });

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  return (
    <div className="min-w-0">
      <p
        className={
          unchangedFile !== null ? "px-3 py-2 text-caption text-muted-foreground" : "sr-only"
        }
      >
        {unchangedFile !== null
          ? "No content changes."
          : wide
            ? "Before on the left, after on the right. Removed lines use −; added lines use +."
            : "Before and after in one column. Removed lines use −; added lines use +."}
      </p>
      <div
        ref={host}
        role="region"
        aria-label={`Before and after changes to ${path}`}
        tabIndex={0}
        className="min-w-0 overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        {unchangedFile !== null ? (
          <File file={unchangedFile} options={options} />
        ) : (
          <MultiFileDiff {...files} options={options} />
        )}
      </div>
    </div>
  );
}
