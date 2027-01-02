import { useLocation } from "@tanstack/react-router";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";

import { bubbleHolding, type ChatBubble } from "../lib/chat-bubbles";

export type SoughtMessage = { messageId: string; visit: string };

const highlightedFor = 2500;

const framesUntilOffscreenHeightsSettle = 4;

const topMargin = 24;

const revealed = new Set<string>();

export function useSoughtMessage(path: string): SoughtMessage | null {
  const visit = useLocation({ select: (location) => location.state.__TSR_key });
  const messageId = useLocation({
    select: (location) => (location.pathname === path ? location.state.soughtMessageId : undefined),
  });

  return useMemo(() => (messageId && visit ? { messageId, visit } : null), [messageId, visit]);
}

function centre(viewport: HTMLElement, message: HTMLElement, leaveLiveEdge: () => void) {
  const { top, height } = message.getBoundingClientRect();
  const above = Math.max((viewport.clientHeight - height) / 2, topMargin);
  const wanted = viewport.scrollTop + top - viewport.getBoundingClientRect().top - above;
  const reachable = Math.min(Math.max(wanted, 0), viewport.scrollHeight - viewport.clientHeight);

  if (Math.abs(reachable - viewport.scrollTop) < 1) return;
  leaveLiveEdge();
  viewport.scrollTo({ top: reachable, behavior: "instant" });
}

export function useRevealedMessage({
  sought,
  bubbles,
  waiting,
  viewportRef,
  leaveLiveEdge,
}: {
  sought: SoughtMessage | null;
  bubbles: ReadonlyArray<ChatBubble>;
  waiting: number;
  viewportRef: RefObject<HTMLElement | null>;
  leaveLiveEdge: RefObject<(() => void) | null>;
}): string | null {
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const frame = useRef(0);
  const position = sought ? bubbleHolding(bubbles, sought.messageId) : -1;
  const bubbleId = position >= waiting ? (bubbles[position]?.id ?? null) : null;

  useEffect(() => {
    const viewport = viewportRef.current;

    if (!sought || bubbleId === null || !viewport?.clientHeight || revealed.has(sought.visit))
      return;

    const message = Array.from(
      viewport.querySelectorAll<HTMLElement>("[data-slot='message'][data-bubble]"),
    ).find((element) => element.dataset.bubble === bubbleId);

    if (!message) return;
    let remaining = framesUntilOffscreenHeightsSettle;

    const settle = () => {
      centre(viewport, message, () => leaveLiveEdge.current?.());
      remaining -= 1;

      if (remaining > 0) frame.current = requestAnimationFrame(settle);
    };

    revealed.add(sought.visit);
    cancelAnimationFrame(frame.current);
    settle();
    setHighlighted(bubbleId);
  }, [sought, bubbleId, viewportRef, leaveLiveEdge]);

  useEffect(() => {
    if (highlighted === null) return;
    const timer = setTimeout(() => setHighlighted(null), highlightedFor);

    return () => clearTimeout(timer);
  }, [highlighted, sought]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return highlighted;
}
