import { type RefObject, useEffect, useRef } from "react";

export function useFocusWhenLost(target: RefObject<HTMLElement | null>, subject: string): void {
  const seen = useRef(subject);

  useEffect(() => {
    if (seen.current === subject) return;
    seen.current = subject;

    if (document.activeElement === document.body) target.current?.focus();
  }, [target, subject]);
}
