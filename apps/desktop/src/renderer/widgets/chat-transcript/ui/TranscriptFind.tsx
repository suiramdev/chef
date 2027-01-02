import { Elevated } from "@chef/ui/fluid/elevated";
import { useEffect, useRef, useState, type RefObject } from "react";

import { FindBar, isFindShortcut } from "../../../shared/ui/find";

export function TranscriptFind({
  viewportRef,
  leaveLiveEdge,
}: {
  viewportRef: RefObject<HTMLElement | null>;
  leaveLiveEdge: RefObject<(() => void) | null>;
}) {
  const [request, setRequest] = useState(0);
  const returnFocus = useRef<HTMLElement | null>(null);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      const { target } = event;
      const viewport = viewportRef.current;

      if (!isFindShortcut(event) || event.defaultPrevented) return;
      if (!viewport?.clientHeight || viewport.closest("[inert], [aria-hidden='true']")) return;
      if (target instanceof Element && target.closest(".xterm")) return;

      event.preventDefault();

      if (target instanceof HTMLElement && !bar.current?.contains(target))
        returnFocus.current = target;

      setRequest((current) => current + 1);
    };

    window.addEventListener("keydown", open);

    return () => window.removeEventListener("keydown", open);
  }, [viewportRef]);

  if (request === 0) return null;

  return (
    <Elevated
      ref={bar}
      offset={3}
      className="absolute inset-x-10 top-1 z-10 ms-auto max-w-80 rounded-control"
    >
      <FindBar
        label="Find in conversation"
        request={request}
        getTarget={() => viewportRef.current}
        onScroll={() => leaveLiveEdge.current?.()}
        onClose={() => {
          const origin = returnFocus.current;

          setRequest(0);
          (origin?.isConnected && origin !== document.body ? origin : viewportRef.current)?.focus({
            preventScroll: true,
          });
        }}
      />
    </Elevated>
  );
}
