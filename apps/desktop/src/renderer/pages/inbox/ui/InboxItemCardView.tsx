import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import type { AgentAvatarId } from "@chef/domain";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { Kbd } from "@chef/ui/components/kbd";
import { Skeleton } from "@chef/ui/components/skeleton";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import type { ReactNode, Ref } from "react";

import { AgentAvatar } from "../../../shared/ui/agent-avatar";

export function InboxLoadingView() {
  return (
    <div role="status" aria-label="Loading the conversation" className="flex flex-col gap-3">
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}

export function InboxUnavailableView({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>Couldn’t load the conversation</AlertTitle>
      <AlertDescription>
        <p>{message}</p>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export function InboxFailureView({ message }: { message: string }) {
  return <p className="text-body break-words text-destructive">{message}</p>;
}

export function InboxItemCardView({
  avatar,
  name,
  place,
  chat,
  waiting,
  since,
  now,
  title,
  titleRef,
  context,
  onOpen,
  onSkip,
  onMarkRead,
  children,
}: {
  avatar: AgentAvatarId | null;
  name: string | null;
  place: string;
  chat: boolean;
  waiting: boolean;
  since: string;
  now: number;
  title: string;
  titleRef?: Ref<HTMLHeadingElement>;
  context?: ReactNode;
  onOpen(): void;
  onSkip?(): void;
  onMarkRead?(): void;
  children: ReactNode;
}) {
  const age = formatCompactRelativeTime(since, now);
  const elapsed = age === "now" ? "just now" : waiting ? `waiting ${age}` : `${age} ago`;

  return (
    <article aria-label={title} className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        {avatar && <AgentAvatar avatar={avatar} className="size-8 shrink-0" />}
        <div className="min-w-0">
          <p className="truncate text-body weight-semibold">{name ?? place}</p>
          <p className="truncate text-caption text-muted-foreground">
            {name !== null && `${chat ? "in your chat" : `in ${place}`} · `}
            {name === null ? elapsed.charAt(0).toUpperCase() + elapsed.slice(1) : elapsed}
          </p>
        </div>
      </header>
      {context}
      <h2
        ref={titleRef}
        tabIndex={-1}
        className="text-display weight-bold text-pretty wrap-break-word outline-none"
      >
        {title}
      </h2>
      {children}
      <footer className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" aria-keyshortcuts="O" onClick={onOpen}>
          <IconArrowUpRight aria-hidden="true" data-icon="inline-start" />
          {chat ? "Open chat" : "Open mission"}
          <Kbd aria-hidden="true">O</Kbd>
        </Button>
        <div className="ml-auto flex gap-1">
          {onMarkRead && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-keyshortcuts="M"
              onClick={onMarkRead}
            >
              Mark as read
              <Kbd aria-hidden="true">M</Kbd>
            </Button>
          )}
          {onSkip && (
            <Button type="button" variant="ghost" size="sm" aria-keyshortcuts="S" onClick={onSkip}>
              Skip
              <Kbd aria-hidden="true">S</Kbd>
            </Button>
          )}
        </div>
      </footer>
    </article>
  );
}
