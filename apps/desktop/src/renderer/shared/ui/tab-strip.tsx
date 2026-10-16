import { useLayoutEffect, useRef, type ReactNode } from "react";

import "./tab-strip.css";

export function TabStrip({ label, children }: { label: string; children: ReactNode }) {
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
      <div ref={viewport} role="tablist" aria-label={label} className="overflow-x-auto">
        <div ref={contents} className="flex w-max items-center gap-0.5">
          {children}
        </div>
      </div>
    </div>
  );
}
