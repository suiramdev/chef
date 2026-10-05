import { Effect } from "effect";
import type { editor as MonacoEditor } from "monaco-editor";
import * as monaco from "monaco-editor/editor/editor.api";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import { useEffect, useRef, useState } from "react";

// The renderer owns Monaco; the worker only computes diffs on text received from the daemon.
globalThis.MonacoEnvironment = { getWorker: () => new EditorWorker() };

export function FileDiffEditor({
  path,
  original,
  modified,
}: {
  path: string;
  original: string;
  modified: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const element = host.current;

    if (!element) return;
    let diff: MonacoEditor.IStandaloneDiffEditor | undefined;
    let before: MonacoEditor.ITextModel | undefined;
    let after: MonacoEditor.ITextModel | undefined;
    let themeObserver: MutationObserver | undefined;
    setLoading(true);
    setError(undefined);
    Effect.runSync(
      Effect.try(() => {
        const theme = () =>
          monaco.editor.setTheme(
            document.documentElement.classList.contains("dark") ? "vs-dark" : "vs",
          );

        theme();
        themeObserver = new MutationObserver(theme);
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["class"],
        });

        before = monaco.editor.createModel(original, "plaintext");
        after = monaco.editor.createModel(modified, "plaintext");
        diff = monaco.editor.createDiffEditor(element, {
          readOnly: true,
          domReadOnly: true,
          originalEditable: false,
          originalAriaLabel: `Before changes to ${path}`,
          modifiedAriaLabel: `After changes to ${path}`,
          accessibilitySupport: "on",
          automaticLayout: true,
          renderSideBySide: true,
          useInlineViewWhenSpaceIsLimited: true,
          renderOverviewRuler: false,
          scrollBeyondLastLine: false,
          minimap: { enabled: false },
          fontSize: 13,
        });

        diff.setModel({ original: before, modified: after });
      }).pipe(
        Effect.match({
          onFailure: () =>
            setError("The diff editor couldn't load. Refresh changes and select the file again."),
          onSuccess: () => undefined,
        }),
      ),
    );

    setLoading(false);

    return () => {
      themeObserver?.disconnect();
      diff?.dispose();
      before?.dispose();
      after?.dispose();
    };
  }, [path, original, modified]);

  return (
    <div className="min-w-0 space-y-2">
      {loading && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading diff editor…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div
        ref={host}
        aria-busy={loading}
        className="h-96 min-h-64 min-w-0 overflow-hidden rounded-md border"
      />
    </div>
  );
}
