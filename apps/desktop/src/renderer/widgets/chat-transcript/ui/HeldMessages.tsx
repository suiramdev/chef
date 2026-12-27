import { unmentionedAttachments } from "@chef/client-runtime/mentions";
import type { HeldMessage, Repository } from "@chef/domain";
import { IconHourglass } from "@pixilui/icons/react/hourglass";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { mentionedText } from "./UserMessageText";

function preview(held: HeldMessage, repositories: ReadonlyArray<Repository>): ReactNode[] {
  const { mentions, attachments } = held.context;
  const unmentioned = unmentionedAttachments(held.context).length;
  const parts = mentionedText({ attachments, text: held.prompt, mentions, repositories });

  if (unmentioned > 0)
    parts.push(` (${unmentioned} ${unmentioned === 1 ? "attachment" : "attachments"})`);

  return parts;
}

function countLabel(count: number): string {
  return `${count} ${count === 1 ? "message" : "messages"}`;
}

export function HeldMessages({
  threadId,
  messages,
  repositories,
}: {
  threadId: string;
  messages: ReadonlyArray<HeldMessage>;
  repositories: ReadonlyArray<Repository>;
}) {
  const id = useId();
  const [announcement, setAnnouncement] = useState("");
  const count = useRef(messages.length);

  useEffect(() => {
    setAnnouncement("");
    count.current = messages.length;
  }, [threadId]);

  useEffect(() => {
    if (messages.length > count.current)
      setAnnouncement("The agent reads your message at its next step.");
    else if (messages.length < count.current && messages.length === 0)
      setAnnouncement("The agent has your messages.");

    count.current = messages.length;
  }, [messages.length]);

  return (
    <>
      {messages.length > 0 && (
        <section
          aria-labelledby={`${id}-title`}
          className="mx-6 overflow-hidden rounded-t-2xl border border-b-0 border-border/80 bg-muted/40 dark:border-border dark:bg-input/10"
        >
          <div className="flex min-w-0 items-center gap-1.5 py-1.5 pr-2.5 pl-2.5 text-xs font-medium text-muted-foreground">
            <IconHourglass aria-hidden="true" className="size-3.5 shrink-0" />
            <span id={`${id}-title`} className="min-w-0 flex-1 truncate">
              {`${countLabel(messages.length)} waiting for the agent's next step`}
            </span>
          </div>
          <ul className="divide-y divide-border/80 border-t border-border/80 dark:divide-border dark:border-border">
            {messages.map((held) => (
              <li key={held.id} className="flex min-w-0 items-center py-1.5 pr-2.5 pl-2.5">
                <span className="min-w-0 flex-1 truncate text-sm" title={held.prompt}>
                  {preview(held, repositories)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
