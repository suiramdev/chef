import { useId, useRef, useState, type DragEvent, type KeyboardEvent } from "react";

import { playSound } from "../lib/sound";

type Drag = { scope: string; id: string; token: string; slot: number | null };

export function useTabReorder(
  type: string,
  move: (scope: string, id: string, toIndex: number) => void,
) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const current = useRef<Drag | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const instructionsId = useId();

  const change = (next: Drag | null) => {
    current.current = next;
    setDrag(next);
  };

  return {
    announcement,
    announce: setAnnouncement,
    instructionsId,
    bind(scope: string, ids: ReadonlyArray<string>, title: (id: string) => string) {
      const place = (id: string, toIndex: number) => {
        move(scope, id, toIndex);
        setAnnouncement(`${title(id)} moved to position ${toIndex + 1} of ${ids.length}.`);
      };

      const accept = (event: DragEvent<HTMLElement>) =>
        current.current?.scope === scope && event.dataTransfer.types.includes(type);

      const target = (next: Drag) => {
        const from = ids.indexOf(next.id);

        if (next.slot === null || from === -1 || next.slot === from || next.slot === from + 1)
          return undefined;

        return next.slot > from ? next.slot - 1 : next.slot;
      };

      const slot = drag?.scope === scope && target(drag) !== undefined ? drag.slot : null;

      return {
        strip: {
          dragType: type,
          onDragOver(event: DragEvent<HTMLElement>) {
            if (!accept(event)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            const next = Array.from(event.currentTarget.querySelectorAll("[data-tab]")).filter(
              (tab) => {
                const bounds = tab.getBoundingClientRect();

                return event.clientX > bounds.left + bounds.width / 2;
              },
            ).length;

            if (current.current!.slot !== next) change({ ...current.current!, slot: next });
          },
          onDragLeave(event: DragEvent<HTMLElement>) {
            if (
              event.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            )
              return;

            if (current.current?.scope === scope) change({ ...current.current, slot: null });
          },
          onDrop(event: DragEvent<HTMLElement>) {
            if (!accept(event)) return;
            event.preventDefault();
            const previous = current.current!;
            const toIndex =
              event.dataTransfer.getData(type) === previous.token ? target(previous) : undefined;

            change(null);

            if (toIndex === undefined) setAnnouncement("Tab move cancelled.");
            else {
              place(previous.id, toIndex);
              playSound("select");
            }
          },
        },
        item(id: string) {
          return {
            "data-dragging": drag?.scope === scope && drag.id === id ? true : undefined,
            "data-drop":
              slot === ids.indexOf(id)
                ? ("before" as const)
                : slot === ids.length && id === ids.at(-1)
                  ? ("after" as const)
                  : undefined,
          };
        },
        handle(id: string) {
          return {
            draggable: ids.length > 1,
            "aria-describedby": instructionsId,
            onKeyDown(event: KeyboardEvent<HTMLElement>) {
              if (
                !event.altKey ||
                !event.shiftKey ||
                event.metaKey ||
                event.ctrlKey ||
                (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
              )
                return;

              event.preventDefault();
              const from = ids.indexOf(id);
              const toIndex = from + (event.key === "ArrowRight" ? 1 : -1);

              if (from === -1 || toIndex < 0 || toIndex >= ids.length) {
                setAnnouncement(
                  `${title(id)} is already ${toIndex < 0 ? "first" : "last"} of ${ids.length}.`,
                );

                return;
              }

              const element = event.currentTarget;
              place(id, toIndex);
              requestAnimationFrame(() => element.focus());
            },
            onDragStart(event: DragEvent<HTMLElement>) {
              if (ids.length < 2) return event.preventDefault();
              const next = { scope, id, token: crypto.randomUUID(), slot: null };

              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData(type, next.token);
              change(next);
            },
            onDragEnd() {
              if (!current.current) return;
              change(null);
              setAnnouncement("Tab move cancelled.");
            },
          };
        },
      };
    },
  };
}
