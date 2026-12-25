"use client";
// www.agentui.pro/components/agents/message-scroller

import { cn } from "cn";
import { useReducedMotion } from "motion/react";
import {
  type ComponentPropsWithRef,
  type MouseEvent,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { PreviewRail, type PreviewRailItem } from "../motion/preview-rail";

const PREVIEW_TITLE_LENGTH = 56;
const PREVIEW_DESCRIPTION_LENGTH = 88;

function truncateMessageText(text: string, limit: number) {
  if (text.length <= limit) return text;
  const excerpt = text.slice(0, limit);
  const boundary = excerpt.lastIndexOf(" ");
  return `${excerpt.slice(0, boundary > limit * 0.65 ? boundary : limit).trim()}…`;
}

const PREVIEW_TEXT_LENGTH = PREVIEW_TITLE_LENGTH + PREVIEW_DESCRIPTION_LENGTH + 2;

function getMessageText(message: HTMLElement) {
  const surface =
    message.querySelector<HTMLElement>('[data-slot="message-bubble-content"]') ??
    message.querySelector<HTMLElement>('[data-slot="message-content"]') ??
    message;
  const walker = surface.ownerDocument.createTreeWalker(surface, NodeFilter.SHOW_TEXT);
  let raw = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    raw += (node as Text).data;
    const text = raw.replace(/\s+/g, " ").trimStart();
    if (text.length > PREVIEW_TEXT_LENGTH) return text.slice(0, PREVIEW_TEXT_LENGTH + 1);
  }
  return raw.replace(/\s+/g, " ").trim();
}

function getMessagePreview(message: HTMLElement, assistantResponse?: HTMLElement) {
  const text = getMessageText(message);
  if (!text) {
    return { label: "Message", description: undefined };
  }

  if (text.length <= PREVIEW_TITLE_LENGTH) {
    const responseText = assistantResponse ? getMessageText(assistantResponse) : "";
    return {
      label: text,
      description: responseText
        ? truncateMessageText(responseText, PREVIEW_DESCRIPTION_LENGTH)
        : undefined,
    };
  }

  const titleExcerpt = text.slice(0, PREVIEW_TITLE_LENGTH);
  const titleBoundary = titleExcerpt.lastIndexOf(" ");
  const titleEnd =
    titleBoundary > PREVIEW_TITLE_LENGTH * 0.65 ? titleBoundary : PREVIEW_TITLE_LENGTH;
  const label = `${text.slice(0, titleEnd).trim()}…`;
  const responseText = assistantResponse
    ? getMessageText(assistantResponse)
    : text.slice(titleEnd).trim();
  return {
    label,
    description: responseText
      ? truncateMessageText(responseText, PREVIEW_DESCRIPTION_LENGTH)
      : undefined,
  };
}

export interface MessageScrollerProps extends ComponentPropsWithRef<"div"> {
  /** Keep streamed output pinned while the reader remains near the end. */
  followOutput?: boolean;
  /** Distance from the end that still counts as following the output. */
  followThreshold?: number;
  /** Smoothly follow growing content. */
  smooth?: boolean;
  /** Reports when the reader leaves or returns to the live edge. */
  onFollowChange?: (following: boolean) => void;
  /** Accessible label for the scrollable transcript. */
  label?: string;
  /** Marks the transcript as waiting for more streamed content. */
  busy?: boolean;
  /** Adds a compact rail for navigating between rendered Message rows. */
  navigation?: "rail";
  /** Accessible label for the optional message navigation rail. */
  navigationLabel?: string;
  viewportClassName?: string;
  contentClassName?: string;
  railClassName?: string;
  viewportRef?: Ref<HTMLElement>;
  /** Receives a function that stops following the output before a caller scrolls the viewport. */
  leaveLiveEdgeRef?: RefObject<(() => void) | null>;
  viewportProps?: Omit<ComponentPropsWithRef<"section">, "children" | "className" | "ref">;
  contentProps?: Omit<ComponentPropsWithRef<"div">, "children" | "className" | "ref">;
}

export function MessageScroller({
  followOutput = true,
  followThreshold = 56,
  smooth = true,
  onFollowChange,
  label = "Thread",
  busy,
  navigation,
  navigationLabel = "Message navigation",
  viewportClassName,
  contentClassName,
  railClassName,
  viewportRef: externalViewportRef,
  leaveLiveEdgeRef,
  viewportProps,
  contentProps,
  className,
  children,
  ...props
}: MessageScrollerProps) {
  const reduce = useReducedMotion() ?? false;
  const viewportRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const followingRef = useRef(followOutput);
  const followOutputRef = useRef(followOutput);
  const viewportHeightRef = useRef(0);
  const scrollHeightRef = useRef(0);
  const readerScrollTopRef = useRef(0);
  const suspendedRef = useRef(false);
  const programmaticScrollRef = useRef(false);
  const scrollTimerRef = useRef<number | undefined>(undefined);
  const railFrameRef = useRef<number | undefined>(undefined);
  const railIdRef = useRef(new WeakMap<HTMLElement, string>());
  const railIdCounterRef = useRef(0);
  const railTargetsRef = useRef(new Map<string, HTMLElement>());
  const [railItems, setRailItems] = useState<PreviewRailItem[]>([]);
  const [activeRailId, setActiveRailId] = useState("");
  const [railAvailable, setRailAvailable] = useState(false);
  const {
    onScroll: onViewportScroll,
    onWheel: onViewportWheel,
    onTouchStart: onViewportTouchStart,
    onKeyDown: onViewportKeyDown,
    onFocusCapture: onViewportFocusCapture,
    ...restViewportProps
  } = viewportProps ?? {};

  const setViewportRef = useCallback(
    (node: HTMLElement | null) => {
      viewportRef.current = node;
      if (typeof externalViewportRef === "function") {
        externalViewportRef(node);
      } else if (externalViewportRef) {
        externalViewportRef.current = node;
      }
    },
    [externalViewportRef],
  );

  const setFollowing = useCallback(
    (next: boolean) => {
      if (followingRef.current === next) return;
      followingRef.current = next;
      onFollowChange?.(next);
    },
    [onFollowChange],
  );

  const updateActiveRailItem = useCallback(() => {
    if (navigation !== "rail") return;
    const viewport = viewportRef.current;
    const targets = [...railTargetsRef.current.entries()];
    if (!viewport || targets.length === 0) return;

    const viewportRect = viewport.getBoundingClientRect();
    if (viewport.scrollTop <= followThreshold) {
      const firstId = targets[0]?.[0] ?? "";
      setActiveRailId((current) => (current === firstId ? current : firstId));
      return;
    }

    const distanceFromEnd = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    if (distanceFromEnd <= followThreshold) {
      const lastId = targets.at(-1)?.[0] ?? "";
      setActiveRailId((current) => (current === lastId ? current : lastId));
      return;
    }

    const viewportCenter = viewportRect.top + viewportRect.height / 2;
    let nearestId = targets[0]?.[0] ?? "";
    let nearestDistance = Number.POSITIVE_INFINITY;

    for (const [id, element] of targets) {
      const rect = element.getBoundingClientRect();
      const messageCenter = rect.top + rect.height / 2;
      const distance = Math.abs(messageCenter - viewportCenter);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestId = id;
      }
    }

    setActiveRailId((current) => (current === nearestId ? current : nearestId));
  }, [followThreshold, navigation]);

  const syncRailItems = useCallback(() => {
    if (navigation !== "rail") return;
    const content = contentRef.current;
    const viewport = viewportRef.current;
    if (!content || !viewport) return;

    const messages = Array.from(content.querySelectorAll<HTMLElement>('[data-slot="message"]'));
    const targets = new Map<string, HTMLElement>();
    const nextAssistant: Array<HTMLElement | undefined> = [];
    for (let index = messages.length - 1, next: HTMLElement | undefined; index >= 0; index--) {
      nextAssistant[index] = next;
      if (messages[index]?.dataset.from === "assistant") next = messages[index];
    }
    const nextItems = messages.map((message, index) => {
      let id = railIdRef.current.get(message);
      if (!id) {
        railIdCounterRef.current += 1;
        id = `message-rail-${railIdCounterRef.current}`;
        railIdRef.current.set(message, id);
      }
      targets.set(id, message);
      const sender = message.dataset.from ?? "thread";
      const assistantResponse = sender === "user" ? nextAssistant[index] : undefined;
      const preview = getMessagePreview(message, assistantResponse);

      return {
        id,
        label: preview.label,
        description: preview.description,
        ariaLabel: `Go to ${sender} message ${index + 1} of ${messages.length}`,
        tone: sender === "assistant" ? ("primary" as const) : undefined,
      };
    });

    railTargetsRef.current = targets;
    setRailItems((current) => {
      const unchanged =
        current.length === nextItems.length &&
        current.every(
          (item, index) =>
            item.id === nextItems[index]?.id &&
            item.label === nextItems[index]?.label &&
            item.description === nextItems[index]?.description &&
            item.ariaLabel === nextItems[index]?.ariaLabel &&
            item.tone === nextItems[index]?.tone,
        );
      return unchanged ? current : nextItems;
    });
    setRailAvailable(messages.length > 1);
  }, [navigation]);

  const scheduleRailSync = useCallback(() => {
    if (navigation !== "rail") return;
    if (railFrameRef.current) cancelAnimationFrame(railFrameRef.current);
    railFrameRef.current = requestAnimationFrame(() => {
      syncRailItems();
      updateActiveRailItem();
    });
  }, [navigation, syncRailItems, updateActiveRailItem]);

  const scrollToEnd = useCallback((behavior: ScrollBehavior) => {
    const viewport = viewportRef.current;
    if (!viewport || !viewport.clientHeight || viewport.closest("[hidden], [inert]")) return;

    programmaticScrollRef.current = true;
    if (typeof viewport.scrollTo === "function") {
      viewport.scrollTo({ top: viewport.scrollHeight, behavior });
    } else {
      viewport.scrollTop = viewport.scrollHeight;
    }
    // The scroll event arrives a frame later; a scroller hidden before then restores this position.
    readerScrollTopRef.current = viewport.scrollTop;
    if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(
      () => {
        programmaticScrollRef.current = false;
      },
      behavior === "smooth" ? 320 : 0,
    );
  }, []);

  const handleScroll = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    if (!viewport.clientHeight || viewport.closest("[hidden], [inert]")) {
      suspendedRef.current = true;
      return;
    }
    // A parked DOM host can lose its native offset before becoming visible.
    // Wait for the resize restoration rather than recording that reset as intent.
    if (suspendedRef.current) return;
    readerScrollTopRef.current = viewport.scrollTop;
    if (programmaticScrollRef.current) return;
    // Resizing a following viewport or its content can emit scroll before ResizeObserver.
    if (
      followingRef.current &&
      (viewport.clientHeight !== viewportHeightRef.current ||
        viewport.scrollHeight !== scrollHeightRef.current)
    )
      return;

    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    setFollowing(distance <= followThreshold);
    updateActiveRailItem();
  }, [followThreshold, setFollowing, updateActiveRailItem]);

  const leaveLiveEdge = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport || !viewport.clientHeight || viewport.closest("[hidden], [inert]")) return;
    suspendedRef.current = false;
    readerScrollTopRef.current = viewport.scrollTop;
    programmaticScrollRef.current = false;
    if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    // Reader intent wins before the next content resize or native scroll event.
    setFollowing(false);
    viewport.scrollTo({ top: viewport.scrollTop, behavior: "instant" });
  }, [setFollowing]);

  useLayoutEffect(() => {
    if (!leaveLiveEdgeRef) return;
    leaveLiveEdgeRef.current = leaveLiveEdge;

    return () => {
      leaveLiveEdgeRef.current = null;
    };
  }, [leaveLiveEdge, leaveLiveEdgeRef]);

  // Restores the position before the first paint: on mount, and each time a hidden
  // <Activity> reveals the scroller again, since hiding it drops the native scroll offset.
  const restorePosition = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport || !viewport.clientHeight || viewport.closest("[hidden], [inert]")) {
      suspendedRef.current = true;
      return;
    }
    suspendedRef.current = false;
    viewportHeightRef.current = viewport.clientHeight;
    scrollHeightRef.current = viewport.scrollHeight;
    if (followOutputRef.current && followingRef.current) {
      scrollToEnd("instant");
    } else if (Math.abs(viewport.scrollTop - readerScrollTopRef.current) >= 1) {
      viewport.scrollTo({ top: readerScrollTopRef.current, behavior: "instant" });
    }
  }, [scrollToEnd]);

  useLayoutEffect(() => {
    if (followOutputRef.current === followOutput) return;
    followOutputRef.current = followOutput;
    followingRef.current = followOutput;
  }, [followOutput]);

  useLayoutEffect(() => {
    restorePosition();

    return () => {
      suspendedRef.current = true;
    };
  }, [restorePosition]);

  // A layout effect so a revealed scroller observes its first resize before the next paint.
  useLayoutEffect(() => {
    const content = contentRef.current;
    const viewport = viewportRef.current;
    if (!content || !viewport || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(() => {
      if (!viewport.clientHeight || viewport.closest("[hidden], [inert]")) {
        suspendedRef.current = true;
        return;
      }
      if (suspendedRef.current) restorePosition();
      viewportHeightRef.current = viewport.clientHeight;
      scrollHeightRef.current = viewport.scrollHeight;
      scheduleRailSync();
      if (!followOutput || !followingRef.current) return;
      scrollToEnd(reduce || !smooth ? "auto" : "smooth");
    });
    observer.observe(content);
    observer.observe(viewport);

    return () => observer.disconnect();
  }, [followOutput, reduce, restorePosition, scheduleRailSync, scrollToEnd, smooth]);

  useEffect(() => {
    if (navigation !== "rail") {
      railTargetsRef.current.clear();
      setRailItems([]);
      setRailAvailable(false);
      return;
    }

    const content = contentRef.current;
    const viewport = viewportRef.current;
    if (!content || !viewport) return;

    scheduleRailSync();
    const mutationObserver =
      typeof MutationObserver === "undefined" ? null : new MutationObserver(scheduleRailSync);
    mutationObserver?.observe(content, {
      childList: true,
      characterData: true,
      subtree: true,
    });

    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleRailSync);
    resizeObserver?.observe(content);
    resizeObserver?.observe(viewport);

    return () => {
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
    };
  }, [navigation, scheduleRailSync]);

  useEffect(
    () => () => {
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
      if (railFrameRef.current) cancelAnimationFrame(railFrameRef.current);
    },
    [],
  );

  const scrollToRailItem = useCallback(
    (item: PreviewRailItem, event?: MouseEvent<HTMLElement>) => {
      const viewport = viewportRef.current;
      const target = railTargetsRef.current.get(item.id);
      if (!viewport || !target) return;
      suspendedRef.current = false;
      if (viewport.scrollHeight <= viewport.clientHeight + 1) {
        setFollowing(true);
        setActiveRailId(item.id);
        return;
      }
      const behavior = event?.detail === 0 || reduce || !smooth ? "instant" : "smooth";

      const lastItem = railItems.at(-1)?.id === item.id;
      setActiveRailId(item.id);
      if (lastItem) {
        setFollowing(true);
        scrollToEnd(behavior);
        return;
      }

      setFollowing(false);
      programmaticScrollRef.current = true;
      const viewportRect = viewport.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const top =
        viewport.scrollTop +
        targetRect.top -
        viewportRect.top -
        (viewport.clientHeight - targetRect.height) / 2;

      if (typeof viewport.scrollTo === "function") {
        viewport.scrollTo({ top, behavior });
      } else {
        viewport.scrollTop = top;
      }
      readerScrollTopRef.current = viewport.scrollTop;
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = window.setTimeout(
        () => {
          programmaticScrollRef.current = false;
        },
        behavior === "smooth" ? 320 : 0,
      );
    },
    [railItems, reduce, scrollToEnd, setFollowing, smooth],
  );

  const viewport = (
    <section
      ref={setViewportRef}
      aria-label={label}
      tabIndex={0}
      {...restViewportProps}
      onFocusCapture={(event) => {
        const viewport = event.currentTarget;
        if (
          event.target !== viewport &&
          viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight > followThreshold
        )
          leaveLiveEdge();
        onViewportFocusCapture?.(event);
      }}
      onScroll={(event) => {
        handleScroll();
        onViewportScroll?.(event);
      }}
      onWheel={(event) => {
        if (event.deltaY < 0) leaveLiveEdge();
        onViewportWheel?.(event);
      }}
      onTouchStart={(event) => {
        leaveLiveEdge();
        onViewportTouchStart?.(event);
      }}
      onKeyDown={(event) => {
        if (
          event.target === event.currentTarget &&
          (["ArrowUp", "PageUp", "Home"].includes(event.key) ||
            (event.key === " " && event.shiftKey))
        ) {
          leaveLiveEdge();
        }
        onViewportKeyDown?.(event);
      }}
      className={cn(
        "h-full overflow-y-auto overscroll-contain outline-none [overflow-anchor:none] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        navigation === "rail"
          ? "[-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          : "[scrollbar-gutter:stable]",
        viewportClassName,
        navigation === "rail" && "px-6 md:px-10",
      )}
    >
      <div
        ref={contentRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-busy={busy}
        className={contentClassName}
        {...contentProps}
      >
        {children}
      </div>
    </section>
  );

  return (
    <div data-slot="message-scroller" className={cn("min-h-0", className)} {...props}>
      {navigation === "rail" ? (
        <PreviewRail
          items={railAvailable ? railItems : []}
          label={navigationLabel}
          activeId={activeRailId}
          onItemSelect={scrollToRailItem}
          previewSide="before"
          highlightActive
          itemSize={14}
          className="h-full min-h-0 overflow-hidden"
          previewContainerClassName="right-8 left-3"
          previewClassName="mr-1 w-64 max-w-full [&_[data-slot=preview-rail-card]]:min-h-20 [&_[data-slot=preview-rail-card]]:p-3 [&_[data-slot=preview-rail-title]]:text-xs [&_[data-slot=preview-rail-title]]:leading-4 [&_[data-slot=preview-rail-description]]:text-xs [&_[data-slot=preview-rail-description]]:leading-4"
          railClassName={cn(
            "absolute inset-y-3 right-1 w-5 content-center py-1 md:w-7 [&_[data-slot=preview-rail-item]]:w-5 md:[&_[data-slot=preview-rail-item]]:w-7 [&_[data-slot=preview-rail-item]]:justify-end [&_[data-slot=preview-rail-tick]]:h-px [&_[data-slot=preview-rail-tick]]:w-4 [&_[data-slot=preview-rail-tick]]:origin-right",
            railAvailable ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0",
            railClassName,
          )}
        >
          {viewport}
        </PreviewRail>
      ) : (
        viewport
      )}
    </div>
  );
}
