import { Button } from "@chef/ui/components/button";
import { ItemGroup } from "@chef/ui/components/item";
import { Popover, PopoverContent, PopoverTrigger } from "@chef/ui/components/popover";
import { Speck } from "@chef/ui/components/speck";
import type { ReactNode } from "react";

export function ElapsedView({ time }: { time: string }) {
  return (
    <span aria-hidden="true" className="shrink-0 font-mono tabular-nums">
      {time}
    </span>
  );
}

export function AgentStatusView({
  name,
  working,
  elapsed,
  open,
  onOpenChange,
  children,
}: {
  name: string;
  working: boolean;
  elapsed?: ReactNode;
  open: boolean;
  onOpenChange(open: boolean): void;
  children?: ReactNode;
}) {
  return (
    <div className="flex justify-center py-1">
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger
          render={<Button type="button" variant="ghost" size="sm" className="max-w-full min-w-0" />}
        >
          {working && <Speck state="busy" />}
          <span className="truncate weight-semibold text-foreground">{name}</span>
          <span className={working ? "sr-only" : "shrink-0"}>
            {working ? "is working" : "is ready"}
          </span>
          {working && elapsed}
        </PopoverTrigger>
        <PopoverContent
          side="top"
          aria-label={`Missions ${name} is running`}
          className="max-h-80 w-116 max-w-(--available-width) overflow-y-auto"
        >
          {children ? (
            <ItemGroup>{children}</ItemGroup>
          ) : (
            <p className="text-muted-foreground">No missions running</p>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
