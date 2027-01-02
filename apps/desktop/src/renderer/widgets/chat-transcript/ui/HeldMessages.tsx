import { unmentionedAttachments } from "@chef/client-runtime/mentions";
import { isHeldReaction } from "@chef/client-runtime/reactions";
import type { HeldMessage, Repository } from "@chef/domain";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { HeldAnnouncementView, HeldMessageView } from "./HeldMessagesView";
import { mentionedText } from "./UserMessageText";

function preview(held: HeldMessage, repositories: ReadonlyArray<Repository>): ReactNode[] {
  const { mentions, attachments } = held.context;
  const unmentioned = unmentionedAttachments(held.context).length;
  const parts = mentionedText({ attachments, text: held.prompt, mentions, repositories });

  if (unmentioned > 0)
    parts.push(` (${unmentioned} ${unmentioned === 1 ? "attachment" : "attachments"})`);

  return parts;
}

export function HeldMessages({
  threadId,
  messages: held,
  repositories,
}: {
  threadId: string;
  messages: ReadonlyArray<HeldMessage>;
  repositories: ReadonlyArray<Repository>;
}) {
  const messages = held.filter((message) => !isHeldReaction(message));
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
      {messages.map((held) => (
        <HeldMessageView key={held.id}>{preview(held, repositories)}</HeldMessageView>
      ))}
      <HeldAnnouncementView text={announcement} />
    </>
  );
}
