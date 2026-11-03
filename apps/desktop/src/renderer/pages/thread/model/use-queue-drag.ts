import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent } from "react";

const mime = "application/x-chef-queued-prompt";

type Drag = { id: string; mode: "pointer" | "keyboard"; token: string; toIndex: number };

export function slotIndex(from: number, gapBeforeRow: number): number {
  return gapBeforeRow > from ? gapBeforeRow - 1 : gapBeforeRow;
}

export function dropMarker(
  ids: ReadonlyArray<string>,
  id: string,
  toIndex: number,
): { id: string; edge: "before" | "after" } | undefined {
  const from = ids.indexOf(id);
  const target = ids[toIndex];

  if (from === -1 || toIndex === from || !target) return undefined;

  return { id: target, edge: toIndex < from ? "before" : "after" };
}

const position = (toIndex: number, count: number) => `position ${toIndex + 1} of ${count}`;

export function useQueueDrag(
  ids: ReadonlyArray<string>,
  disabled: boolean,
  reorder: (id: string, toIndex: number) => void,
) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const current = useRef<Drag | null>(null);
  const refocus = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const instructionsId = useId();
  const order = ids.join("\n");

  const change = (next: Drag | null) => {
    current.current = next;
    setDrag(next);
  };

  const focus = (id: string) => {
    refocus.current = id;
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-queue-drag="${CSS.escape(id)}"]`)?.focus(),
    );
  };

  const cancel = () => {
    const previous = current.current;

    if (!previous) return;
    change(null);
    setAnnouncement(
      `Move cancelled. Message stays at ${position(ids.indexOf(previous.id), ids.length)}.`,
    );

    if (previous.mode === "keyboard") focus(previous.id);
  };

  const commit = () => {
    const previous = current.current;

    if (!previous) return;
    const from = ids.indexOf(previous.id);

    if (from === -1 || previous.toIndex === from) return cancel();
    change(null);
    reorder(previous.id, previous.toIndex);
    setAnnouncement(`Message moved to ${position(previous.toIndex, ids.length)}.`);
    focus(previous.id);
  };

  useEffect(() => {
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || current.current?.mode !== "keyboard") return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };

    window.addEventListener("keydown", escape, true);

    return () => window.removeEventListener("keydown", escape, true);
  });

  useEffect(() => {
    const previous = current.current;

    if (previous && !ids.includes(previous.id)) {
      change(null);
      setAnnouncement("The message you were moving was sent, so the move was cancelled.");
    } else if (previous && previous.toIndex >= ids.length)
      change({ ...previous, toIndex: ids.length - 1 });

    if (ids.length < 2) change(null);
    const id = refocus.current;
    const focusLost = document.activeElement === document.body || !document.activeElement;
    refocus.current = null;

    if (id && focusLost)
      document.querySelector<HTMLElement>(`[data-queue-drag="${CSS.escape(id)}"]`)?.focus();
  }, [order]);

  useEffect(() => {
    if (disabled) change(null);
  }, [disabled]);

  const marker = drag ? dropMarker(ids, drag.id, drag.toIndex) : undefined;
  const enabled = !disabled && ids.length > 1;

  return {
    announcement,
    instructionsId,
    handle(id: string) {
      return {
        "data-queue-drag": id,
        draggable: enabled,
        disabled: !enabled,
        "aria-describedby": instructionsId,
        "aria-pressed": drag?.id === id,
        onClick() {
          if (current.current?.mode === "keyboard" && current.current.id === id) return commit();
          const from = ids.indexOf(id);

          if (!enabled || from === -1) return;
          change({ id, mode: "keyboard", token: crypto.randomUUID(), toIndex: from });
          setAnnouncement(
            `Picked up message at ${position(from, ids.length)}. Use the Up and Down arrows to move it, Enter to drop, Escape to cancel.`,
          );
        },
        onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
          const next = current.current;

          if (next?.mode !== "keyboard" || next.id !== id) return;
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          const toIndex = next.toIndex + (event.key === "ArrowDown" ? 1 : -1);

          if (toIndex < 0 || toIndex >= ids.length) {
            setAnnouncement(`Message is already ${toIndex < 0 ? "first" : "last"}.`);

            return;
          }

          change({ ...next, toIndex });
          setAnnouncement(`Message moved to ${position(toIndex, ids.length)}.`);
        },
        onBlur() {
          if (current.current?.mode === "keyboard" && current.current.id === id) cancel();
        },
        onDragStart(event: DragEvent<HTMLButtonElement>) {
          const from = ids.indexOf(id);

          if (!enabled || from === -1) return event.preventDefault();
          const next: Drag = { id, mode: "pointer", token: crypto.randomUUID(), toIndex: from };

          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(mime, next.token);
          const row = event.currentTarget.closest("[data-queue-row]");

          if (row) event.dataTransfer.setDragImage(row, 12, row.clientHeight / 2);
          change(next);
        },
        onDragEnd() {
          cancel();
        },
      };
    },
    target(id: string) {
      const accept = (event: DragEvent<HTMLElement>) =>
        current.current?.mode === "pointer" && event.dataTransfer.types.includes(mime);

      return {
        "data-queue-row": id,
        "data-dragging": drag?.id === id ? true : undefined,
        "data-drop": marker?.id === id ? marker.edge : undefined,
        onDragOver(event: DragEvent<HTMLElement>) {
          if (!accept(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          const previous = current.current!;
          const bounds = event.currentTarget.getBoundingClientRect();
          const slot = ids.indexOf(id) + (event.clientY > bounds.top + bounds.height / 2 ? 1 : 0);
          const toIndex = slotIndex(ids.indexOf(previous.id), slot);

          if (previous.toIndex !== toIndex) change({ ...previous, toIndex });
        },
        onDragLeave(event: DragEvent<HTMLElement>) {
          const list = event.currentTarget.parentElement;
          const previous = current.current;

          if (
            previous?.mode !== "pointer" ||
            (event.relatedTarget instanceof Node && list?.contains(event.relatedTarget))
          )
            return;

          change({ ...previous, toIndex: ids.indexOf(previous.id) });
        },
        onDrop(event: DragEvent<HTMLElement>) {
          if (!accept(event)) return;
          event.preventDefault();

          if (event.dataTransfer.getData(mime) !== current.current?.token) return cancel();
          commit();
        },
      };
    },
  };
}
