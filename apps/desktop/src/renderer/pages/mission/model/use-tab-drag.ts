import type { MissionLayout } from "@chef/domain";
import { useId, useRef, useState, type DragEvent } from "react";

import { maxVisiblePanes, visiblePaneIds, type PanePlacement } from "./workbench-layout";

const mime = "application/x-chef-mission-tab";
const edges: ReadonlyArray<PanePlacement> = ["left", "right", "above", "below"];
const edgeZone = 0.25;

export type TabDrop =
  | { kind: "strip"; group: string; index: number }
  | { kind: "center"; group: string }
  | { kind: "edge"; group: string; placement: PanePlacement };

type TabDrag = { tab: string; source: string; token: string; drop: TabDrop | null };

function sameDrop(left: TabDrop | null, right: TabDrop | null) {
  return JSON.stringify(left) === JSON.stringify(right);
}

const ignore = () => {};

export function useTabDrag(
  missionId: string,
  layout: MissionLayout,
  move: (tab: string, drop: TabDrop) => void,
  cancelled: () => void,
) {
  const [drag, setDrag] = useState<TabDrag | null>(null);
  const current = useRef<TabDrag | null>(null);
  const instructionsId = useId();
  const visible = visiblePaneIds(layout);

  const change = (next: TabDrag | null) => {
    current.current = next;
    setDrag(next);
  };

  const resolve = (event: DragEvent<HTMLElement>, group: string): TabDrop | null => {
    const active = current.current!;
    const source = layout.groups.find((item) => item.id === active.source);
    const header = event.currentTarget.querySelector<HTMLElement>("[data-pane-header]");
    const bounds = event.currentTarget.getBoundingClientRect();
    const top = header?.getBoundingClientRect().bottom ?? bounds.top;

    if (header && event.clientY <= top) {
      const index = Array.from(header.querySelectorAll<HTMLElement>("[data-tab]")).filter((tab) => {
        const rect = tab.getBoundingClientRect();

        return event.clientX > rect.left + rect.width / 2;
      }).length;

      const from = group === active.source ? (source?.tabIds.indexOf(active.tab) ?? -1) : -1;

      return from !== -1 && (index === from || index === from + 1)
        ? null
        : { kind: "strip", group, index };
    }

    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - top) / Math.max(1, bounds.bottom - top);
    const distances = [x, 1 - x, y, 1 - y];
    const nearest = Math.min(...distances);
    const canSplit =
      visible.size < maxVisiblePanes && !(group === active.source && source?.tabIds.length === 1);

    if (nearest < edgeZone && canSplit)
      return { kind: "edge", group, placement: edges[distances.indexOf(nearest)]! };

    return group === active.source ? null : { kind: "center", group };
  };

  return {
    drop: drag?.drop ?? null,
    dragging: drag?.tab ?? null,
    instructionsId,
    strip: { dragType: mime, onDragOver: ignore, onDragLeave: ignore, onDrop: ignore },
    tab(tab: string, source: string) {
      return {
        draggable: true,
        onDragStart(event: DragEvent<HTMLElement>) {
          const next: TabDrag = {
            tab,
            source,
            token: `${missionId}:${crypto.randomUUID()}`,
            drop: null,
          };

          change(next);
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(mime, next.token);
        },
        onDragEnd() {
          if (!current.current) return;
          change(null);
          cancelled();
        },
      };
    },
    target(group: string) {
      const accept = (event: DragEvent<HTMLElement>) =>
        current.current !== null && visible.has(group) && event.dataTransfer.types.includes(mime);

      return {
        onDragOverCapture(event: DragEvent<HTMLElement>) {
          if (!accept(event)) return;
          const drop = resolve(event, group);
          const previous = current.current!;

          if (!sameDrop(previous.drop, drop)) change({ ...previous, drop });
          if (!drop) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";

          if (drop.kind !== "strip") event.stopPropagation();
        },
        onDragLeave(event: DragEvent<HTMLElement>) {
          if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )
            return;

          if (current.current?.drop?.group === group) change({ ...current.current, drop: null });
        },
        onDropCapture(event: DragEvent<HTMLElement>) {
          if (!accept(event)) return;
          event.preventDefault();
          event.stopPropagation();
          const active = current.current!;
          const drop = resolve(event, group);
          change(null);

          if (event.dataTransfer.getData(mime) !== active.token || !drop) return cancelled();
          move(active.tab, drop);
        },
      };
    },
  };
}
