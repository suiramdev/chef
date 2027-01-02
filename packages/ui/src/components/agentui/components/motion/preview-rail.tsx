"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  type FocusEvent,
  memo,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { cn } from "../../../fluid/lib/utils";
import { EASE_OUT, SPRING_LAYOUT } from "../../lib/ease";
import { useDismiss } from "../../lib/hooks/use-dismiss";
import { useHoverGesture } from "../../lib/hooks/use-hover-gesture";
import { useTapGesture } from "../../lib/hooks/use-tap-gesture";

export interface PreviewRailItem {
  id: string;
  label: string;
  tone?: "primary";
  ariaLabel?: string;
  description?: ReactNode;
  href?: string;
  target?: "_blank" | "_self" | "_parent" | "_top";
  rel?: string;
}

export interface PreviewRailProps {
  items: PreviewRailItem[];
  label?: string;
  orientation?: "vertical" | "horizontal";
  activeId?: string;
  defaultActiveId?: string;
  onActiveChange?: (id: string) => void;
  onItemSelect?: (item: PreviewRailItem, event?: MouseEvent<HTMLElement>) => void;
  renderPreview?: (item: PreviewRailItem) => ReactNode;
  showPreview?: boolean;
  previewSide?: "before" | "after";
  highlightActive?: boolean;
  itemSize?: number;
  children?: ReactNode;
  className?: string;
  railClassName?: string;
  previewContainerClassName?: string;
  previewClassName?: string;
}

function DefaultPreview({ item }: { item: PreviewRailItem }) {
  return (
    <div
      data-slot="preview-rail-card"
      className="rounded-2xl border border-border bg-card p-4 shadow-sm"
    >
      <p
        data-slot="preview-rail-title"
        className="font-medium text-card-foreground [overflow-wrap:anywhere]"
      >
        {item.label}
      </p>
      {item.description ? (
        <div
          data-slot="preview-rail-description"
          className="mt-1 text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]"
        >
          {item.description}
        </div>
      ) : null}
    </div>
  );
}

interface RailHandlers {
  enter: (item: PreviewRailItem, event: PointerEvent<HTMLElement>) => void;
  press: (item: PreviewRailItem, event: PointerEvent<HTMLElement>) => void;
  drop: () => void;
  focus: (item: PreviewRailItem, element: HTMLElement) => void;
  select: (item: PreviewRailItem, event: MouseEvent<HTMLElement>) => void;
}

// Memoized, so moving along a long rail renders the few ticks that change, not every one.
const RailTick = memo(function RailTick({
  item,
  selected,
  highlighted,
  scale,
  instant,
  isHorizontal,
  itemSize,
  handlers,
}: {
  item: PreviewRailItem;
  selected: boolean;
  highlighted: boolean;
  scale: number;
  instant: boolean;
  isHorizontal: boolean;
  itemSize: number;
  handlers: RefObject<RailHandlers>;
}) {
  const shared = {
    "data-slot": "preview-rail-item",
    "aria-label": item.ariaLabel ?? item.label,
    onPointerEnter: (event: PointerEvent<HTMLElement>) => handlers.current.enter(item, event),
    onPointerDown: (event: PointerEvent<HTMLElement>) => handlers.current.press(item, event),
    onPointerCancel: () => handlers.current.drop(),
    onKeyDown: () => handlers.current.drop(),
    onFocus: (event: FocusEvent<HTMLElement>) => handlers.current.focus(item, event.currentTarget),
    onClick: (event: MouseEvent<HTMLElement>) => handlers.current.select(item, event),
    style: isHorizontal ? { width: itemSize } : { height: itemSize },
    className: cn(
      "relative flex text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
      isHorizontal ? "h-12 w-6 items-end justify-center" : "h-6 w-12 items-center",
    ),
  };
  const tick = (
    <motion.span
      data-slot="preview-rail-tick"
      aria-hidden="true"
      animate={isHorizontal ? { scaleY: scale } : { scaleX: scale }}
      transition={instant ? { duration: 0 } : SPRING_LAYOUT}
      className={cn(
        "block bg-current",
        isHorizontal ? "h-12 w-0.5 origin-bottom" : "h-0.5 w-12 origin-left",
        item.tone === "primary"
          ? highlighted
            ? "text-primary"
            : "text-primary/60"
          : highlighted
            ? "text-foreground"
            : undefined,
      )}
    />
  );

  return item.href ? (
    <a
      {...shared}
      href={item.href}
      target={item.target}
      rel={item.rel ?? (item.target === "_blank" ? "noreferrer noopener" : undefined)}
      aria-current={selected ? "page" : undefined}
    >
      {tick}
    </a>
  ) : (
    <button {...shared} type="button" aria-current={selected ? "location" : undefined}>
      {tick}
    </button>
  );
});

export function PreviewRail({
  items,
  label = "Section navigation",
  orientation = "vertical",
  activeId,
  defaultActiveId,
  onActiveChange,
  onItemSelect,
  renderPreview,
  showPreview = true,
  previewSide = "after",
  highlightActive = false,
  itemSize = 24,
  children,
  className,
  railClassName,
  previewContainerClassName,
  previewClassName,
}: PreviewRailProps) {
  const uid = useId();
  const reduce = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const [internalActiveId, setInternalActiveId] = useState(defaultActiveId ?? items[0]?.id ?? "");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // A finger cannot hover, so a tap lights the tick instead. Kept apart from
  // the hovered one: they end in different ways, and a stray mouse move must
  // not clear a tick the keyboard or a tap chose.
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const instant = reduce === true || focusedId !== null;
  // A click carries no pointerType, so the pointerdown before it is what says
  // whether the activation was a tap. Keyboard activation has none at all.
  const tap = useTapGesture<boolean>();
  const hover = useHoverGesture();

  const clearPinned = useCallback(() => setPinnedId(null), []);

  // The next tap outside the rail stands in for the pointer leaving it. The
  // card is a preview, so that tap passes through to whatever it landed on.
  useDismiss(pinnedId !== null, clearPinned, rootRef);

  const requestedActiveId = activeId ?? internalActiveId;
  const selectedId = items.some((item) => item.id === requestedActiveId)
    ? requestedActiveId
    : (items[0]?.id ?? "");
  const displayedId = hoveredId ?? pinnedId ?? focusedId ?? "";
  const highlightedId = displayedId || (highlightActive ? selectedId : "");
  const displayedIndex = items.findIndex((item) => item.id === highlightedId);
  const rowTemplate = items.length ? `repeat(${items.length}, ${itemSize}px)` : undefined;
  const isHorizontal = orientation === "horizontal";

  const selectItem = (id: string) => {
    if (activeId === undefined) setInternalActiveId(id);
    onActiveChange?.(id);
  };

  const latest: RailHandlers = {
    enter: (item, event) => {
      if (hover.enter(event)) setHoveredId(item.id);
    },
    press: (item, event) => {
      tap.start(event, pinnedId === item.id);
      setFocusedId(null);
    },
    // A gesture the platform takes away sends no click, and a key press
    // starts an activation that never had a pointer behind it: either
    // one leaves a record the next click would read as a tap of its own.
    drop: () => tap.drop(),
    focus: (item, element) => {
      if (element.matches(":focus-visible")) setFocusedId(item.id);
    },
    select: (item, event) => {
      const gesture = tap.take();
      const tapped = gesture !== null && gesture.pointerType !== "mouse";

      if (tapped) {
        // A link would otherwise show its preview and leave the page in
        // the same tap, so the card is never read: the first tap lights
        // the tick, the second follows the link.
        if (item.href && !gesture.state) {
          event.preventDefault();
          setPinnedId(item.id);
          return;
        }
        setPinnedId(item.id);
      }

      selectItem(item.id);
      onItemSelect?.(item, event);
    },
  };
  const handlers = useRef(latest);
  useLayoutEffect(() => {
    handlers.current = latest;
  });

  const previewed = items.findIndex((item) => item.id === displayedId);
  const previewedItem = items[previewed];

  return (
    <motion.div
      layoutRoot
      ref={rootRef}
      onBlur={(event) => {
        // Both tick sources leave with the focus: a tap does not always land
        // focus, but when it does, tabbing away must not strand the card.
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setFocusedId(null);
          setPinnedId(null);
        }
      }}
      className={cn(
        "isolate relative flex w-full overflow-visible",
        isHorizontal ? "min-h-64 flex-col items-center justify-center" : "min-h-80",
        className,
      )}
    >
      <nav
        aria-label={label}
        onPointerLeave={(event) => {
          // A touch pointer leaves on lift, which would clear the tick the tap
          // just chose — that one is cleared by the outside tap instead.
          if (hover.leave(event)) setHoveredId(null);
        }}
        style={
          isHorizontal ? { gridTemplateColumns: rowTemplate } : { gridTemplateRows: rowTemplate }
        }
        className={cn(
          "relative z-10 grid shrink-0",
          isHorizontal ? "h-12 w-fit max-w-full self-center justify-center" : "w-12 content-center",
          railClassName,
        )}
      >
        {items.map((item, index) => {
          const highlighted = item.id === highlightedId;
          const distance =
            displayedIndex < 0 ? Number.POSITIVE_INFINITY : Math.abs(index - displayedIndex);

          return (
            <RailTick
              key={item.id}
              item={item}
              selected={item.id === selectedId}
              highlighted={highlighted}
              scale={highlighted ? 1 : distance === 1 ? 0.68 : distance === 2 ? 0.44 : 0.25}
              instant={instant}
              isHorizontal={isHorizontal}
              itemSize={itemSize}
              handlers={handlers}
            />
          );
        })}
      </nav>

      {showPreview ? (
        <div
          aria-hidden="true"
          inert
          style={
            isHorizontal ? { gridTemplateColumns: rowTemplate } : { gridTemplateRows: rowTemplate }
          }
          className={cn(
            "pointer-events-none absolute z-50 grid",
            isHorizontal
              ? "top-1/2 left-1/2 h-5 w-fit max-w-full -translate-x-1/2 -translate-y-1/2 justify-center"
              : previewSide === "before"
                ? "inset-y-0 right-16 left-4 content-center"
                : "inset-y-0 right-4 left-16 content-center",
            previewContainerClassName,
          )}
        >
          {previewedItem ? (
            <div
              key={previewedItem.id}
              style={
                isHorizontal
                  ? { width: itemSize, gridColumnStart: previewed + 1 }
                  : { height: itemSize, gridRowStart: previewed + 1 }
              }
              className={cn(
                "relative flex items-center",
                isHorizontal ? "justify-center" : undefined,
              )}
            >
              <div
                className={cn(
                  isHorizontal
                    ? "absolute bottom-12 left-1/2 w-72 -translate-x-1/2"
                    : cn("w-full max-w-sm", previewSide === "before" && "ml-auto"),
                  previewClassName,
                )}
              >
                <motion.div
                  layoutId={`preview-rail-card-${uid}`}
                  transition={instant ? { duration: 0 } : SPRING_LAYOUT}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={previewedItem.id}
                      initial={instant ? { opacity: 0 } : { opacity: 0, y: 4, filter: "blur(6px)" }}
                      animate={instant ? { opacity: 1 } : { opacity: 1, y: 0, filter: "blur(0px)" }}
                      exit={
                        instant
                          ? { opacity: 0 }
                          : {
                              opacity: 0,
                              y: -2,
                              filter: "blur(4px)",
                              transition: {
                                duration: 0.12,
                                ease: EASE_OUT,
                              },
                            }
                      }
                      transition={{
                        duration: instant ? 0 : 0.18,
                        ease: EASE_OUT,
                      }}
                    >
                      {renderPreview ? (
                        renderPreview(previewedItem)
                      ) : (
                        <DefaultPreview item={previewedItem} />
                      )}
                    </motion.div>
                  </AnimatePresence>
                </motion.div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {children ? <div className="min-h-0 min-w-0 flex-1">{children}</div> : null}
    </motion.div>
  );
}
