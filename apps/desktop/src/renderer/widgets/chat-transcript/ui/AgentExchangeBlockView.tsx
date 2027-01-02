import { formatFullDate } from "@chef/client-runtime/relative-time";
import {
  AgentExchange,
  AgentExchangeContent,
  AgentExchangeMessage,
  AgentExchangeTrigger,
} from "@chef/ui/components/agent-exchange";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";

export function AgentExchangeNameView({ name, agentId }: { name: string; agentId?: string }) {
  return agentId === undefined ? (
    name
  ) : (
    <Link to="/agents/$agentId" params={{ agentId }}>
      {name}
    </Link>
  );
}

export function AgentExchangeSentView({
  mission,
  text,
  ask,
}: {
  mission?: ReactNode;
  text: string | null;
  ask: boolean;
}) {
  return (
    <>
      {mission && <p className="text-muted-foreground">Posted in {mission}</p>}
      {text ? (
        <ResponseMarkdown text={text} animated={false} />
      ) : (
        <p className="text-muted-foreground">The message text wasn't saved.</p>
      )}
      {ask && <p className="text-muted-foreground">Asked for an answer.</p>}
    </>
  );
}

export function AgentExchangeMessageView({
  kind,
  avatar,
  sender,
  recipient,
  sentAt,
  time,
  children,
}: {
  kind: "sent" | "received" | "hand-off" | "report";
  avatar?: ReactNode;
  sender: ReactNode;
  recipient?: ReactNode;
  sentAt: string;
  time: string | null;
  children: ReactNode;
}) {
  return (
    <AgentExchangeMessage
      data-kind={kind}
      avatar={avatar}
      sender={sender}
      recipient={recipient}
      time={
        time === null ? undefined : (
          <WithTooltip label={formatFullDate(sentAt)}>
            <time dateTime={sentAt}>{time}</time>
          </WithTooltip>
        )
      }
    >
      {children}
    </AgentExchangeMessage>
  );
}

export function AgentExchangeBlockView({
  open,
  summary,
  avatars,
  onOpenChange,
  children,
}: {
  open: boolean;
  summary: string;
  avatars: ReactNode[];
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <AgentExchange open={open} onOpenChange={onOpenChange}>
      <AgentExchangeTrigger avatars={avatars.length > 0 ? avatars : undefined}>
        {summary}
      </AgentExchangeTrigger>
      <AgentExchangeContent aria-label={summary}>{children}</AgentExchangeContent>
    </AgentExchange>
  );
}
