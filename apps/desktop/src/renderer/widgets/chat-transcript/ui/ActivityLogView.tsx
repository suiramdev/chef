import { IconReasoning } from "@pixilui/icons/react/reasoning";
import type { ReactNode } from "react";

export function ActivityLogView({ children }: { children: ReactNode }) {
  return (
    <section aria-label="Agent work" className="flex min-w-0 flex-col gap-3">
      <h3 className="flex items-center gap-1.5 text-caption text-muted-foreground">
        <IconReasoning aria-hidden="true" className="size-3.5" />
        Agent work
      </h3>
      {children}
    </section>
  );
}
