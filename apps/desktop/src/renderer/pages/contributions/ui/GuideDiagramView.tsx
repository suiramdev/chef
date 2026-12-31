import type { GuideDiagramChange } from "@chef/domain";
import type { ReactNode, Ref } from "react";

import type { Box } from "../lib/flow-layout";

const boxes: Record<GuideDiagramChange, string> = {
  none: "bg-card",
  added: "border-diff-added-foreground/50 bg-diff-added-foreground/10",
  changed: "border-diff-modified-foreground/50 bg-diff-modified-foreground/10",
  removed: "border-dashed border-diff-removed-foreground/50",
};

const strokes: Record<GuideDiagramChange, string> = {
  none: "stroke-muted-foreground",
  added: "stroke-diff-added-foreground",
  changed: "stroke-diff-modified-foreground",
  removed: "stroke-diff-removed-foreground",
};

const legends = {
  added: { label: "Added", color: "bg-diff-added-foreground" },
  changed: { label: "Changed", color: "bg-diff-modified-foreground" },
  removed: { label: "Removed", color: "bg-diff-removed-foreground" },
} as const;

export function DiagramView({
  ref,
  title,
  added = false,
  changed = false,
  removed = false,
  children,
}: {
  ref?: Ref<HTMLDivElement>;
  title: string;
  added?: boolean;
  changed?: boolean;
  removed?: boolean;
  children: ReactNode;
}) {
  const shown = { added, changed, removed };

  return (
    <figure aria-label={title} className="min-w-0 rounded-container border">
      <figcaption className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 pt-2.5 text-caption">
        <span className="weight-semibold">{title}</span>
        <span className="flex gap-3 text-muted-foreground">
          {(["added", "changed", "removed"] as const).map(
            (change) =>
              shown[change] && (
                <span key={change} className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`size-2 rounded-full ${legends[change].color}`}
                  />
                  {legends[change].label}
                </span>
              ),
          )}
        </span>
      </figcaption>
      <div className="p-4">
        <div ref={ref} className="flex min-w-0 flex-col items-center">
          {children}
        </div>
      </div>
    </figure>
  );
}

export function DiagramBoxView({
  label,
  detail,
  change = "none",
  fill = false,
}: {
  label: string;
  detail?: string | null;
  change?: GuideDiagramChange;
  fill?: boolean;
}) {
  return (
    <div
      className={`flex min-w-0 flex-col justify-center rounded-control border px-3 py-2 ${fill ? "h-full" : "w-full"} ${boxes[change]}`}
    >
      <span
        className={`text-body weight-semibold wrap-break-word ${change === "removed" ? "text-muted-foreground line-through" : ""}`}
      >
        {label}
      </span>
      {detail && (
        <span className="text-caption wrap-break-word text-muted-foreground">{detail}</span>
      )}
      {change !== "none" && <span className="sr-only">{`(${legends[change].label})`}</span>}
    </div>
  );
}

export function DiagramCanvasView({
  width,
  height,
  children,
}: {
  width: number;
  height: number;
  children: ReactNode;
}) {
  return (
    <svg
      aria-hidden="true"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="max-w-full overflow-visible"
    >
      {children}
    </svg>
  );
}

export function CanvasBoxView({ box, children }: { box: Box; children: ReactNode }) {
  return (
    <foreignObject x={box.x} y={box.y} width={box.width} height={box.height}>
      {children}
    </foreignObject>
  );
}

export function CanvasTextView({
  box,
  align = "bottom",
  solid = false,
  children,
}: {
  box: Box;
  align?: "bottom" | "middle";
  solid?: boolean;
  children: string;
}) {
  return (
    <foreignObject x={box.x} y={box.y} width={box.width} height={box.height}>
      <div
        className={`flex h-full justify-center text-center text-caption text-muted-foreground ${align === "bottom" ? "items-end" : "items-center"}`}
      >
        <span
          className={`line-clamp-2 max-w-full wrap-break-word ${solid ? "bg-background px-1" : ""}`}
        >
          {children}
        </span>
      </div>
    </foreignObject>
  );
}

export function CanvasArrowView({
  path,
  tip,
  heading,
  change = "none",
}: {
  path: string;
  tip: { x: number; y: number };
  heading: "right" | "left" | "down" | "up";
  change?: GuideDiagramChange;
}) {
  const turns = { right: 0, down: 90, left: 180, up: 270 };

  return (
    <g fill="none" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d={path} className={strokes[change]} />
      <path
        d="M -6 -4.5 L 0 0 L -6 4.5"
        transform={`translate(${tip.x} ${tip.y}) rotate(${turns[heading]})`}
        className={strokes[change]}
      />
    </g>
  );
}

export function CanvasLifelineView({ x, from, to }: { x: number; from: number; to: number }) {
  return <line x1={x} x2={x} y1={from} y2={to} strokeDasharray="3 4" className="stroke-border" />;
}

export function DiagramStepsView({
  hidden = false,
  children,
}: {
  hidden?: boolean;
  children: ReactNode;
}) {
  return <ol className={hidden ? "sr-only" : "flex w-full min-w-0 flex-col gap-3"}>{children}</ol>;
}

export function DiagramStepView({ children }: { children: ReactNode }) {
  return <li className="flex min-w-0 flex-col gap-1.5">{children}</li>;
}

export function DiagramLinkView({ to, label }: { to: string; label?: string | null }) {
  return (
    <p className="ps-3 text-caption text-muted-foreground">
      <span aria-hidden="true">→ </span>
      {label && <span>{`${label}: `}</span>}
      <span className="weight-semibold text-foreground">{to}</span>
    </p>
  );
}

export function DiagramMessageView({
  from,
  to,
  text,
  change = "none",
}: {
  from: string;
  to: string;
  text: string;
  change?: GuideDiagramChange;
}) {
  return (
    <li className="flex min-w-0 flex-col gap-0.5">
      <span className="text-caption text-muted-foreground">
        {from === to ? from : `${from} → ${to}`}
        {change !== "none" && ` · ${legends[change].label}`}
      </span>
      <span className="text-body wrap-break-word">{text}</span>
    </li>
  );
}

export function ComparisonView({ before, after }: { before: ReactNode; after: ReactNode }) {
  return (
    <div className="@container w-full">
      <div className="grid gap-4 @md:grid-cols-2">
        <div role="group" aria-label="Before" className="flex min-w-0 flex-col gap-2">
          <span className="text-caption text-muted-foreground">Before</span>
          {before}
        </div>
        <div role="group" aria-label="After" className="flex min-w-0 flex-col gap-2">
          <span className="text-caption text-muted-foreground">After</span>
          {after}
        </div>
      </div>
    </div>
  );
}
