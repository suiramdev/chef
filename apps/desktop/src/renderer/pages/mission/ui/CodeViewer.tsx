import type { editor as Monaco } from "monaco-editor/editor/editor.api";
import { useEffect, useLayoutEffect, useRef } from "react";

import { monaco } from "../lib/monaco";
import { FileDocument, openDocument, type DiskText } from "../model/file-document";
import { fileKey, useFileEdits, type FileTarget } from "../model/file-edits";
import { CodeViewerView, EditBarView } from "./CodeViewerView";

function hexColor(color: string): string {
  const context = document.createElement("canvas").getContext("2d");

  if (!context) return "#000000";
  context.fillStyle = color;

  return String(context.fillStyle);
}

function applyTheme(host: HTMLElement) {
  const dark = document.documentElement.classList.contains("dark");
  const colors = getComputedStyle(host);
  const background = hexColor(colors.backgroundColor);

  monaco.editor.defineTheme("chef", {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": background,
      "editor.foreground": hexColor(colors.color),
      "editorGutter.background": background,
      "editorStickyScroll.background": background,
    },
  });

  monaco.editor.setTheme("chef");
}

export function CodeViewer({
  target,
  disk,
  readOnly,
  onDiskStale,
}: {
  target: FileTarget;
  disk: DiskText;
  readOnly: boolean;
  onDiskStale(): void;
}) {
  const { missionId, repositoryId, path } = target;
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<Monaco.IStandaloneCodeEditor>(null);
  const opened = useRef<FileDocument>(null);
  const viewState = useRef<Monaco.ICodeEditorViewState>(null);
  const edit = useFileEdits((state) => state.edits[fileKey(target)]);
  const latest = useRef({ disk, readOnly, save });

  latest.current = { disk, readOnly, save };

  async function save(overwrite: boolean) {
    if (latest.current.readOnly) return;
    if (await opened.current?.save(overwrite)) onDiskStale();
  }

  function discard() {
    opened.current?.discard();
    onDiskStale();
    editor.current?.focus();
  }

  useLayoutEffect(() => {
    const element = host.current;

    if (!element) return;
    applyTheme(element);

    const file = openDocument({ missionId, repositoryId, path }, latest.current.disk);
    const created = monaco.editor.create(element, {
      model: file.model,
      theme: "chef",
      readOnly: latest.current.readOnly,
      ariaLabel: `Contents of ${path}`,
      automaticLayout: true,
      fixedOverflowWidgets: true,
      fontFamily: getComputedStyle(element).fontFamily,
      fontSize: 13,
      hideCursorInOverviewRuler: true,
      minimap: { enabled: false },
      overviewRulerBorder: false,
      padding: { top: 8, bottom: 8 },
      scrollBeyondLastLine: false,
    });

    created.addAction({
      id: "chef.save",
      label: "Save",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
      run: () => latest.current.save(false),
    });

    if (viewState.current) created.restoreViewState(viewState.current);
    editor.current = created;
    opened.current = file;

    const themes = new MutationObserver(() => applyTheme(element));
    themes.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style"],
    });

    return () => {
      viewState.current = created.saveViewState();
      editor.current = null;
      opened.current = null;
      themes.disconnect();
      created.dispose();
      file.detach();
    };
  }, [missionId, repositoryId, path]);

  useEffect(() => {
    const view = editor.current?.saveViewState() ?? null;

    if (opened.current?.receive(disk)) editor.current?.restoreViewState(view);
  }, [disk]);

  useEffect(() => {
    editor.current?.updateOptions({ readOnly });
  }, [readOnly]);

  return (
    <CodeViewerView host={host}>
      {edit && (
        <EditBarView
          saving={edit.saving}
          conflict={edit.conflict}
          error={edit.error}
          readOnly={readOnly}
          onSave={() => void save(edit.conflict !== null)}
          onDiscard={discard}
        />
      )}
    </CodeViewerView>
  );
}
