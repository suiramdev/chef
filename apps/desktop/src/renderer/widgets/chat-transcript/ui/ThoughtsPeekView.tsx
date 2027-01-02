import { AgentTraceTyping } from "@chef/ui/components/agent-trace";
import { Button } from "@chef/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@chef/ui/components/popover";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { IconReasoning } from "@pixilui/icons/react/reasoning";
import type { ReactElement, ReactNode } from "react";

import { MessageBubble } from "./thread-transcript";

const hoverDelay = 150;

function ThoughtsPopup({
  trigger,
  onOpenChange,
  children,
}: {
  trigger: ReactElement;
  onOpenChange?(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <Popover onOpenChange={onOpenChange}>
      <PopoverTrigger openOnHover delay={hoverDelay} closeDelay={hoverDelay} render={trigger} />
      <PopoverContent
        side="top"
        align="start"
        aria-label="Agent thoughts"
        className="w-104 max-w-(--available-width)"
      >
        <ScrollArea className="flex max-h-80 flex-col">
          <div className="flex min-w-0 flex-col gap-2.5">{children}</div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}

export function ThoughtsTimeView({ children }: { children: ReactNode }) {
  return <div className="text-caption text-muted-foreground">{children}</div>;
}

export function TypingBubbleView({ working, children }: { working: string; children?: ReactNode }) {
  return (
    <ThoughtsPopup
      trigger={
        <button
          type="button"
          data-slot="typing-bubble"
          aria-label={`${working}. Show thoughts`}
          className="cursor-pointer rounded-container outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <MessageBubble from="assistant">
            <AgentTraceTyping />
          </MessageBubble>
        </button>
      }
    >
      {children ?? <p className="text-muted-foreground">Getting started…</p>}
    </ThoughtsPopup>
  );
}

export function AnswerThoughtsView({
  onOpenChange,
  children,
}: {
  onOpenChange?(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <ThoughtsPopup
      onOpenChange={onOpenChange}
      trigger={
        // eslint-disable-next-line ff/icon-tooltip
        <Button type="button" variant="ghost" size="icon-xs" aria-label="Show thoughts">
          <IconReasoning aria-hidden="true" />
        </Button>
      }
    >
      {children}
    </ThoughtsPopup>
  );
}
