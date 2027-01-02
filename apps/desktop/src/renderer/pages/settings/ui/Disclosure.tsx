import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { IconForward } from "@pixilui/icons/react/forward";
import type { ReactNode } from "react";

export function Disclosure({
  label,
  value,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  value?: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger
        render={
          <button
            type="button"
            className="flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left text-body transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          />
        }
      >
        <IconForward aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="shrink-0 weight-semibold">{label}</span>
        {value && (
          <span className="min-w-0 flex-1 text-right text-caption break-words text-muted-foreground">
            {value}
          </span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="border-t">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
