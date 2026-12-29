import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { IconHourglass } from "@pixilui/icons/react/hourglass";
import { Link } from "@tanstack/react-router";
import { useId, type ReactNode } from "react";

export function WaitingMissionView({
  missionId,
  name,
  needs,
  children,
}: {
  missionId: string;
  name: string;
  needs: string;
  children: ReactNode;
}) {
  return (
    <li aria-label={`${name} waits on you`} className="flex flex-col gap-2">
      <p className="flex min-w-0 items-center gap-2 text-sm">
        <IconGitFork aria-hidden="true" className="size-4 shrink-0" />
        <Link
          to="/missions/$missionId"
          params={{ missionId }}
          className="min-w-0 truncate font-medium underline-offset-4 hover:underline"
        >
          {name}
        </Link>
        <span className="shrink-0 text-xs text-muted-foreground">needs {needs}</span>
      </p>
      {children}
    </li>
  );
}

export function WaitingOnYouView({
  count,
  open,
  onOpenChange,
  children,
}: {
  count: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  const id = useId();

  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      render={<section aria-labelledby={`${id}-title`} />}
      className="mx-6 mb-2 rounded-2xl border border-border/80 bg-muted/40 dark:border-border dark:bg-input/10"
    >
      <CollapsibleTrigger
        render={
          <button
            type="button"
            className="flex w-full min-w-0 items-center gap-1.5 rounded-2xl px-2.5 py-1.5 text-left text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        <IconHourglass aria-hidden="true" className="size-3.5 shrink-0" />
        <span id={`${id}-title`} className="min-w-0 flex-1 truncate">
          Waiting on you
        </span>
        <span className="shrink-0">{count}</span>
        <IconForward aria-hidden="true" className="size-4 shrink-0" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ScrollArea className="flex max-h-80 flex-col">
          <ul className="flex flex-col gap-3 border-t border-border/80 p-2.5 dark:border-border">
            {children}
          </ul>
        </ScrollArea>
      </CollapsibleContent>
    </Collapsible>
  );
}
