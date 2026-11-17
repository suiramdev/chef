import type { MissionLayout } from "@chef/domain";
import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent } from "react";

import {
  groupTitle,
  visiblePaneIds,
  type PanePlacement,
  type PaneTitles,
} from "./workbench-layout";

const mime = "application/x-chef-mission-pane";
const edges: ReadonlyArray<PanePlacement> = ["left", "right", "above", "below"];

type Dock = {
  source: string;
  target: string;
  placement: PanePlacement;
  mode: "pointer" | "keyboard";
  token: string;
};

export function usePaneDrag(
  missionId: string,
  layout: MissionLayout,
  move: (source: string, target: string, edge: PanePlacement) => void,
  titles?: PaneTitles,
) {
  const [dock, setDock] = useState<Dock | null>(null);
  const current = useRef<Dock | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const instructionsId = useId();
  const visible = visiblePaneIds(layout);
  const title = (id: string) => groupTitle(layout, id, titles);

  const focus = (id: string) =>
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(`[data-pane-id="${CSS.escape(id)}"] [data-pane-drag]`)
        ?.focus(),
    );

  const change = (next: Dock | null) => {
    current.current = next;
    setDock(next);

    if (next && next.target)
      setAnnouncement(
        `${title(next.source)}: ${next.placement} of ${title(next.target)}. Enter to drop, Escape to cancel.`,
      );
  };

  const cancel = () => {
    const previous = current.current;
    change(null);

    if (previous) {
      setAnnouncement("Pane move cancelled.");
      focus(previous.source);
    }
  };

  useEffect(() => {
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && current.current) {
        event.preventDefault();
        const previous = current.current;
        current.current = null;
        setDock(null);
        setAnnouncement("Pane move cancelled.");
        focus(previous.source);
      }
    };

    window.addEventListener("keydown", escape, true);

    return () => window.removeEventListener("keydown", escape, true);
  }, []);

  const commit = () => {
    const next = current.current;

    if (
      !next ||
      !next.target ||
      next.source === next.target ||
      !visible.has(next.source) ||
      !visible.has(next.target)
    )
      return cancel();

    change(null);
    move(next.source, next.target, next.placement);
    setAnnouncement(`${title(next.source)} moved ${next.placement} of ${title(next.target)}.`);
    focus(next.source);
  };

  const start = (source: string, mode: Dock["mode"]) => {
    const target = layout.groups.find((pane) => pane.id !== source && visible.has(pane.id));

    if (!target) return;
    const next: Dock = {
      source,
      target: mode === "keyboard" ? target.id : "",
      placement: "right",
      mode,
      token: `${missionId}:${crypto.randomUUID()}`,
    };

    change(next);

    return next;
  };

  return {
    dock,
    announcement,
    instructionsId,
    handle(source: string) {
      return {
        draggable: visible.size > 1,
        disabled: visible.size < 2,
        "aria-describedby": instructionsId,
        "aria-pressed": dock?.source === source,
        onClick() {
          if (current.current?.mode === "keyboard" && current.current.source === source) commit();
          else start(source, "keyboard");
        },
        onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
          const next = current.current;

          if (!next || next.mode !== "keyboard" || next.source !== source) return;
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
          event.preventDefault();

          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            const index = edges.indexOf(next.placement);
            change({
              ...next,
              placement: edges[(index + (event.key === "ArrowRight" ? 1 : 3)) % 4]!,
            });
          } else {
            const targets = layout.groups.filter(
              (pane) => pane.id !== source && visible.has(pane.id),
            );

            const index = targets.findIndex((pane) => pane.id === next.target);
            const target =
              targets[
                (index + (event.key === "ArrowDown" ? 1 : targets.length - 1)) % targets.length
              ];

            if (target) change({ ...next, target: target.id });
          }
        },
        onDragStart(event: DragEvent<HTMLButtonElement>) {
          const next = start(source, "pointer");

          if (!next) return event.preventDefault();
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(mime, next.token);
        },
        onDragEnd() {
          if (current.current) cancel();
        },
      };
    },
    target(target: string) {
      const accept = (event: DragEvent<HTMLElement>) =>
        current.current?.mode === "pointer" &&
        current.current.source !== target &&
        visible.has(target) &&
        event.dataTransfer.types.includes(mime);

      return {
        onDragOverCapture(event: DragEvent<HTMLElement>) {
          if (!accept(event)) return;
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = "move";
          const bounds = event.currentTarget.getBoundingClientRect();
          const x = (event.clientX - bounds.left) / bounds.width;
          const y = (event.clientY - bounds.top) / bounds.height;
          const distances = [x, 1 - x, y, 1 - y];
          const placement = edges[distances.indexOf(Math.min(...distances))]!;
          const previous = current.current!;

          if (previous.target !== target || previous.placement !== placement)
            change({ ...previous, target, placement });
        },
        onDragLeave(event: DragEvent<HTMLElement>) {
          if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )
            return;

          if (current.current?.mode === "pointer" && current.current.target === target)
            change({ ...current.current, target: "" });
        },
        onDropCapture(event: DragEvent<HTMLElement>) {
          if (!accept(event)) return;
          event.preventDefault();
          event.stopPropagation();

          if (
            event.dataTransfer.getData(mime) !== current.current?.token ||
            current.current.target !== target
          )
            return cancel();

          commit();
        },
      };
    },
  };
}
