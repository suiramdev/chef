import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import type { AgentAvatarId } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconInbox } from "@pixilui/icons/react/inbox";
import { useId, type ReactNode, type Ref } from "react";

import { AgentAvatar } from "../../../shared/ui/agent-avatar";

export function InboxRowView({
  avatar,
  title,
  place,
  since,
  now,
  onSelect,
}: {
  avatar: AgentAvatarId | null;
  title: string;
  place: string;
  since: string;
  now: number;
  onSelect(): void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className="flex w-full min-w-0 items-center gap-3 rounded-control px-2 py-1.5 text-left text-body outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
      >
        {avatar ? (
          <AgentAvatar avatar={avatar} className="size-5 shrink-0" />
        ) : (
          <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
            <IconChat aria-hidden="true" className="size-4" />
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="max-w-2/5 truncate text-caption text-muted-foreground">{place}</span>
        <span className="w-8 shrink-0 text-right text-caption text-muted-foreground tabular-nums">
          {formatCompactRelativeTime(since, now)}
        </span>
      </button>
    </li>
  );
}

export function InboxGroupView({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) {
  const id = useId();

  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h2 id={id} className="px-2 text-caption weight-semibold text-muted-foreground">
        {title}
        {count !== undefined && <span className="ml-1.5 tabular-nums">{count}</span>}
      </h2>
      <ul className="flex flex-col">{children}</ul>
    </section>
  );
}

export function InboxEmptyView({ titleRef }: { titleRef?: Ref<HTMLHeadingElement> }) {
  return (
    <Empty className="m-auto">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconInbox aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>
          <h2 ref={titleRef} tabIndex={-1} className="outline-none">
            Nothing needs you
          </h2>
        </EmptyTitle>
        <EmptyDescription>
          Questions, approvals and finished missions show up here.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function InboxPageView({
  count,
  all,
  onAllChange,
  children,
}: {
  count: number;
  all: boolean;
  onAllChange(all: boolean): void;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2.5 px-5">
        <h1 className="text-title weight-semibold">Inbox</h1>
        {count > 0 && (
          <>
            <p role="status" className="text-caption text-muted-foreground tabular-nums">
              {count} waiting
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => onAllChange(!all)}
            >
              {all ? "One by one" : "Show all"}
            </Button>
          </>
        )}
      </header>
      <ScrollArea className="flex min-h-0 flex-1 flex-col">
        <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col gap-8 px-6 pt-10 pb-16">
          {children}
        </div>
      </ScrollArea>
    </div>
  );
}
