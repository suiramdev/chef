import { useLayoutEffect, useRef, type DragEvent, type ReactNode } from "react";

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
  const viewport = useRef<HTMLDivElement>(null);
  const contents = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = viewport.current!;
    const content = contents.current!;
    const update = () => {
      element.dataset.scrollLeft = String(element.scrollLeft > 1);
      element.dataset.scrollRight = String(
        element.scrollWidth - element.clientWidth - element.scrollLeft > 1,
      );
    };

    const observer = new ResizeObserver(update);

    observer.observe(element);
    observer.observe(content);
    element.addEventListener("scroll", update, { passive: true });
    update();

    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", update);
    };
  }, []);

  return (
    <div data-tab-strip className="relative min-w-0">
      <div
        ref={viewport}
        role="tablist"
        aria-label={label}
        className="overflow-x-auto"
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
        <div ref={contents} className="flex w-max items-center gap-0.5">
          {children}
        </div>
      </div>
    </div>
  );
}
