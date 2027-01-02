import { useEffect, useRef, useState, type RefObject } from "react";

export function useWidth<Element extends HTMLElement>(): [RefObject<Element | null>, number] {
  const element = useRef<Element>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    if (!element.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width));
    });

    observer.observe(element.current);

    return () => observer.disconnect();
  }, []);

  return [element, width];
}
