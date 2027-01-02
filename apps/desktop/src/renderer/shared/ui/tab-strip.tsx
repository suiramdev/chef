import { type DragEvent, type ReactNode } from "react";

import "./tab-strip.css";

const autoScrollEdge = 32;

type TabStripDrop = {
  dragType: string;
  onDragOver(event: DragEvent<HTMLElement>): void;
  onDragLeave(event: DragEvent<HTMLElement>): void;
  onDrop(event: DragEvent<HTMLElement>): void;
};

export function TabStrip({
  label,
  drop,
  children,
}: {
  label: string;
  drop?: TabStripDrop;
  children: ReactNode;
}) {
  return (
    <div data-tab-strip className="relative min-w-0">
      <div
        role="tablist"
        aria-label={label}
        className="scroll-fade-x overflow-x-auto"
        onDragOver={
          drop &&
          ((event) => {
            if (event.dataTransfer.types.includes(drop.dragType)) {
              const element = event.currentTarget;
              const bounds = element.getBoundingClientRect();
              const left = event.clientX - bounds.left;
              const right = bounds.right - event.clientX;

              if (left < autoScrollEdge) element.scrollLeft -= autoScrollEdge - left;
              else if (right < autoScrollEdge) element.scrollLeft += autoScrollEdge - right;
            }

            drop.onDragOver(event);
          })
        }
        onDragLeave={drop?.onDragLeave}
        onDrop={drop?.onDrop}
      >
        <div className="flex w-max items-center gap-0.5">{children}</div>
      </div>
    </div>
  );
}
