import { IconHourglass } from "@pixilui/icons/react/hourglass";
import { useId, type ReactNode } from "react";

function countLabel(count: number): string {
  return `${count} ${count === 1 ? "message" : "messages"}`;
}

export function HeldMessageView({ prompt, children }: { prompt: string; children: ReactNode }) {
  return (
    <li className="flex min-w-0 items-center py-1.5 pr-2.5 pl-2.5">
      <span className="min-w-0 flex-1 truncate text-sm" title={prompt}>
        {children}
      </span>
    </li>
  );
}

export function HeldMessagesView({
  count,
  announcement,
  children,
}: {
  count: number;
  announcement: string;
  children: ReactNode;
}) {
  const id = useId();

  return (
    <>
      {count > 0 && (
        <section
          aria-labelledby={`${id}-title`}
          className="mx-6 overflow-hidden rounded-t-2xl border border-b-0 border-border/80 bg-muted/40 dark:border-border dark:bg-input/10"
        >
          <div className="flex min-w-0 items-center gap-1.5 py-1.5 pr-2.5 pl-2.5 text-xs font-medium text-muted-foreground">
            <IconHourglass aria-hidden="true" className="size-3.5 shrink-0" />
            <span id={`${id}-title`} className="min-w-0 flex-1 truncate">
              {`${countLabel(count)} waiting for the agent's next step`}
            </span>
          </div>
          <ul className="divide-y divide-border/80 border-t border-border/80 dark:divide-border dark:border-border">
            {children}
          </ul>
        </section>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
