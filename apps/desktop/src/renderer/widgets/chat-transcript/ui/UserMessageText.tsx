import { sentMention } from "@chef/client-runtime/mentions";
import type { MessageAttachment, PromptMention, Repository } from "@chef/domain";
import type { ReactNode } from "react";

import { SentAttachment } from "./MessageAttachments";
import { AgentMention, SentMention } from "./SentMention";
import { UserMessageTextView } from "./UserMessageTextView";

type MentionedTextProps = {
  missionId?: string | null;
  threadId?: string;
  attachments: ReadonlyArray<MessageAttachment>;
  text: string;
  mentions: ReadonlyArray<PromptMention>;
  repositories: ReadonlyArray<Repository>;
};

export function mentionedText({
  missionId,
  threadId,
  attachments,
  text,
  mentions,
  repositories,
}: MentionedTextProps): ReactNode[] {
  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const { start, end, target } of mentions.toSorted((a, b) => a.start - b.start)) {
    if (start < cursor || end > text.length || start >= end) continue;
    if (start > cursor) parts.push(text.slice(cursor, start));
    const chip = text.slice(start, end);

    parts.push(
      target.type === "attachment" ? (
        <SentAttachment
          key={start}
          missionId={missionId}
          threadId={threadId}
          attachment={attachments.find((item) => item.id === target.attachmentId)}
          name={chip}
          inline
        />
      ) : target.type === "bot" || target.type === "assistant" ? (
        <AgentMention key={start} target={target} text={chip} />
      ) : (
        <SentMention key={start} mention={sentMention(target, chip, repositories)} />
      ),
    );

    cursor = end;
  }

  parts.push(text.slice(cursor));

  return parts;
}

export function UserMessageText(props: MentionedTextProps & { missionId: string | null }) {
  return <UserMessageTextView>{mentionedText(props)}</UserMessageTextView>;
}
