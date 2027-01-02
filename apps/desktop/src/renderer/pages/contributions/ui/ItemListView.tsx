import type { KeyboardEvent, ReactNode, Ref } from "react";

function move(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-item-row]"));
  const at = rows.findIndex((row) => row === document.activeElement);

  if (at === -1) return;
  event.preventDefault();
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? rows.length - 1
        : Math.min(rows.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)));

  rows[next]?.focus();
  rows[next]?.scrollIntoView({ block: "nearest" });
}

export function ItemRowsView({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="flex flex-col">
      {children}
    </ul>
  );
}

export function ItemGroupView({
  relation,
  title,
  count,
  children,
}: {
  relation: "review-requested" | "assigned" | "authored";
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`forge-group-${relation}`}>
      <h2
        id={`forge-group-${relation}`}
        className="mb-1 flex items-center gap-1.5 px-3 text-caption weight-semibold text-muted-foreground"
      >
        {title}
        <span className="tabular-nums">{count}</span>
      </h2>
      {children}
    </section>
  );
}

export function ItemListView({
  ref,
  children,
}: {
  ref?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div ref={ref} onKeyDown={move} className="@container flex flex-col gap-6">
      {children}
    </div>
  );
}
