"use client";
// www.agentui.pro/components/agents/agent-activity

import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { EASE_OUT, SPRING_LAYOUT, SPRING_SWAP } from "../../../lib/ease";
import { AgentDisclosure } from "../agent-disclosure";
import { ThinkingShimmer } from "../loading-states/thinking-shimmer";
import { ActivityRow } from "./activity-row";
import type { AgentActivityContentType, AgentActivityItem, AgentActivityProps } from "./types";

export type {
  AgentActivityContentType,
  AgentActivityItem,
  AgentActivityProps,
  AgentActivitySearch,
  AgentActivityStatus,
  AgentActivityStep,
  AgentActivityText,
  AgentActivityTool,
  AgentActivityTrace,
  AgentSearchResult,
  AgentStepStatus,
  AgentTraceKind,
} from "./types";

function formatDuration(duration: number) {
  const seconds = Math.max(0, Math.round(duration));
  if (seconds < 60) return `${seconds}s`;

  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder === 0 ? `${minutes}m` : `${minutes}m ${remainder}s`;
}

function useControllableOpen({
  open,
  defaultOpen,
  onOpenChange,
}: {
  open?: boolean;
  defaultOpen: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const controlled = open !== undefined;
  const currentOpen = open ?? internalOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (!controlled) setInternalOpen(next);
      onOpenChange?.(next);
    },
    [controlled, onOpenChange],
  );

  return [currentOpen, setOpen] as const;
}

function getContentType(items: AgentActivityItem[]): AgentActivityContentType {
  const first = items[0]?.type;
  return first && items.every((item) => item.type === first) ? first : "mixed";
}

function getActiveLabel(type: AgentActivityContentType) {
  if (type === "search") return "Searching the web…";
  if (type === "tool") return "Running tools…";
  if (type === "trace") return "Working through the run…";
  if (type === "mixed") return "Working through it…";
  return "Thinking…";
}

function getSummary(
  type: AgentActivityContentType,
  items: AgentActivityItem[],
  duration: number,
): ReactNode {
  if (type === "step" || type === "text") {
    return (
      <>
        Thought for <span className="tabular-nums">{formatDuration(duration)}</span>
      </>
    );
  }
  if (type === "search") return "Searched the web";
  if (type === "tool") {
    return `Ran ${items.length} ${items.length === 1 ? "tool" : "tools"}`;
  }
  if (type === "trace") {
    const messages = items.filter(
      (item) => item.type === "trace" && (item.kind === "thinking" || item.kind === "message"),
    ).length;
    const tools = items.length - messages;
    return `${tools} ${tools === 1 ? "tool call" : "tool calls"}, ${messages} ${messages === 1 ? "message" : "messages"}`;
  }
  return `Completed ${items.length} ${items.length === 1 ? "step" : "steps"}`;
}

export function AgentActivity({
  items,
  contentType: initialContentType,
  status = "working",
  duration = 0,
  open,
  defaultOpen = false,
  onOpenChange,
  collapseOnComplete = true,
  expandWhileWorking = true,
  activeLabel,
  summary,
  renderWorkingStatus,
  renderCompletedStatus,
  maxHeight = 208,
  className,
  contentClassName,
}: AgentActivityProps) {
  const [keyboard, setKeyboard] = useState(false);
  const reduce = (useReducedMotion() ?? false) || keyboard;
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const contentId = `${baseId}-content`;
  const contentRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const previousStatus = useRef(status);
  const [contentHeight, setContentHeight] = useState(0);
  const [currentOpen, setOpen] = useControllableOpen({
    open,
    defaultOpen,
    onOpenChange,
  });
  const working = status === "working";
  const pinned = working && expandWhileWorking;
  const expanded = pinned || currentOpen;
  const contentType = items.length ? getContentType(items) : (initialContentType ?? "mixed");
  const cappedHeight = Math.min(contentHeight, Math.max(0, maxHeight));
  const viewportHeight = pinned ? Math.max(0, maxHeight) : cappedHeight;
  const capped = contentHeight > maxHeight;
  // SAFETY: rows exist only while the disclosure is open or still closing; a collapsed activity keeps no row DOM, effects or layout animations.
  const [rowsMounted, setRowsMounted] = useState(expanded);
  const firstRender = useRef(true);
  const latestExpanded = useRef(expanded);

  if (expanded && !rowsMounted) setRowsMounted(true);
  const scrollable = capped && expanded;
  const followRef = useRef(true);
  const [edges, setEdges] = useState({ top: false, bottom: false });

  const updateEdges = useCallback(() => {
    const node = viewportRef.current;
    if (!node) return;
    const top = node.scrollTop > 1;
    const bottom = node.scrollHeight - node.clientHeight - node.scrollTop > 1;
    setEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
  }, []);

  const handleScroll = () => {
    const node = viewportRef.current;
    if (!node) return;
    if (working) {
      followRef.current = node.scrollHeight - node.clientHeight - node.scrollTop <= 4;
    }
    updateEdges();
  };

  useLayoutEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    if (working && followRef.current) {
      node.scrollTop = node.scrollHeight;
    }
    updateEdges();
  }, [contentHeight, viewportHeight, working, expanded, items.length, rowsMounted, updateEdges]);

  useEffect(() => {
    if (working) followRef.current = true;
  }, [working]);

  useLayoutEffect(() => {
    const node = contentRef.current;
    if (!node) return;

    const measure = () => setContentHeight(node.offsetHeight);
    measure();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    latestExpanded.current = expanded;
  }, [expanded]);

  useLayoutEffect(() => {
    // SAFETY: rows that mount on expand are measured before paint, so the disclosure opens at its final height.
    if (firstRender.current) firstRender.current = false;
    else if (contentRef.current) setContentHeight(contentRef.current.offsetHeight);
  }, [rowsMounted]);

  useEffect(() => {
    if (previousStatus.current === "working" && status === "complete" && expandWhileWorking) {
      setOpen(!collapseOnComplete);
    }
    previousStatus.current = status;
  }, [collapseOnComplete, expandWhileWorking, setOpen, status]);

  const toggle = () => {
    const next = !currentOpen;
    setOpen(next);
    if (next) {
      followRef.current = working;
      requestAnimationFrame(() => {
        const node = viewportRef.current;
        if (!node) return;
        node.scrollTo({ top: working ? node.scrollHeight : 0 });
        updateEdges();
      });
    }
  };

  const liveLabel = activeLabel ?? getActiveLabel(contentType);
  const completedSummary = summary ?? getSummary(contentType, items, duration);
  const workingStatus = renderWorkingStatus ? (
    renderWorkingStatus({ label: liveLabel, duration })
  ) : (
    <ThinkingShimmer>{liveLabel}</ThinkingShimmer>
  );
  const maskImage =
    capped && (edges.top || edges.bottom)
      ? `linear-gradient(to bottom, ${edges.top ? "transparent, black 12px" : "black, black"}, ${edges.bottom ? "black calc(100% - 12px), transparent" : "black"})`
      : undefined;

  return (
    <div
      data-state={working ? "working" : expanded ? "open" : "closed"}
      data-content={contentType}
      aria-busy={working}
      onKeyDownCapture={() => setKeyboard(true)}
      onPointerDownCapture={() => setKeyboard(false)}
      className={cn("w-full text-sm", className)}
    >
      {pinned ? (
        <div
          id={triggerId}
          role="status"
          className="flex min-h-7 min-w-0 items-center [overflow-wrap:anywhere] text-muted-foreground"
        >
          {workingStatus}
        </div>
      ) : (
        <button
          id={triggerId}
          type="button"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={toggle}
          className="group flex min-h-7 max-w-full min-w-0 items-center gap-1.5 rounded-md text-left font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          {working ? (
            <span role="status" className="min-w-0 [overflow-wrap:anywhere]">
              {workingStatus}
            </span>
          ) : (
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {renderCompletedStatus
                ? renderCompletedStatus({ summary: completedSummary, duration })
                : completedSummary}
            </span>
          )}
          <motion.span
            aria-hidden="true"
            animate={{ rotate: expanded ? 180 : 0 }}
            transition={reduce ? { duration: 0 } : SPRING_SWAP}
            className="inline-flex shrink-0 text-muted-foreground/70 group-hover:text-foreground"
          >
            <ChevronDown className="size-3.5" />
          </motion.span>
        </button>
      )}

      <AgentDisclosure
        id={contentId}
        instant={reduce}
        role="region"
        aria-labelledby={triggerId}
        open={expanded}
        openHeight={viewportHeight}
        onAnimationComplete={() => {
          if (!latestExpanded.current) setRowsMounted(false);
        }}
      >
        <div
          ref={viewportRef}
          tabIndex={scrollable ? 0 : undefined}
          onScroll={handleScroll}
          className={cn(
            "scrollbar-hide pr-1",
            scrollable ? "overflow-y-auto" : "overflow-y-hidden",
          )}
          style={{ height: viewportHeight, maskImage, WebkitMaskImage: maskImage }}
        >
          <div ref={contentRef} role="list" className={cn("space-y-0.5 py-2", contentClassName)}>
            {rowsMounted ? (
              <AnimatePresence mode="popLayout" initial={firstRender.current}>
                {items.map((item) => (
                  <motion.div
                    layout="position"
                    key={item.id}
                    role="listitem"
                    initial={reduce ? { opacity: 1 } : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduce ? { opacity: 0 } : { opacity: 0, y: -3 }}
                    transition={
                      reduce
                        ? { duration: 0 }
                        : {
                            opacity: { duration: 0.18, ease: EASE_OUT },
                            y: SPRING_LAYOUT,
                            layout: SPRING_LAYOUT,
                          }
                    }
                  >
                    <ActivityRow item={item} />
                  </motion.div>
                ))}
              </AnimatePresence>
            ) : null}
          </div>
        </div>
      </AgentDisclosure>
    </div>
  );
}
