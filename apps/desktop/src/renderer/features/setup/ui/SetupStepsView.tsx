import type { ReactNode } from "react";

export function SetupStepsView({ children }: { children: ReactNode }) {
  return (
    <nav aria-label="Setup steps" className="w-full">
      <ol className="grid grid-cols-5 gap-2">{children}</ol>
    </nav>
  );
}

export function SetupStepView({
  label,
  state,
  current,
  onOpen,
}: {
  label: string;
  state: "todo" | "done" | "skipped";
  current: boolean;
  onOpen(): void;
}) {
  return (
    <li>
      <button
        type="button"
        data-state={state}
        aria-current={current ? "step" : undefined}
        onClick={onOpen}
        className="group flex w-full cursor-pointer flex-col gap-2 rounded-control text-left text-caption text-muted-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring aria-[current]:weight-semibold aria-[current]:text-foreground"
      >
        <span
          aria-hidden="true"
          className="h-0 w-full border-t-2 border-border group-aria-[current]:border-primary group-data-[state=done]:border-primary group-data-[state=skipped]:border-dashed group-data-[state=skipped]:border-muted-foreground"
        />
        <span>
          {label}
          {state !== "todo" && <span className="sr-only">{state}</span>}
        </span>
      </button>
    </li>
  );
}
