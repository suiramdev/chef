import type { MessageAttachment, MessageContext, PromptMention, Repository } from "@chef/domain";
import type { ReactNode } from "react";

import { sentMention } from "../../../shared/ui/prompt-composer";
import { SentAttachment } from "./MessageAttachments";
import { AgentMention, SentMention } from "./SentMention";

type MentionedTextProps = {
  missionId?: string;
  attachments: ReadonlyArray<MessageAttachment>;
  text: string;
  mentions: ReadonlyArray<PromptMention>;
  repositories: ReadonlyArray<Repository>;
};

export function unmentionedAttachments({
  attachments,
  mentions,
}: MessageContext): MessageAttachment[] {
  return attachments.filter(
    (attachment) =>
      !mentions.some(
        ({ target }) => target.type === "attachment" && target.attachmentId === attachment.id,
      ),
  );
}

// SAFETY: mentions point at agents and project context; attachments are files sent with the message. Each keeps its own component so they never read as the same thing.
export function mentionedText({
  missionId,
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
          attachment={attachments.find((item) => item.id === target.attachmentId)}
          name={chip}
          inline
        />
      ) : target.type === "bot" || target.type === "pi" ? (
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

export function UserMessageText(props: MentionedTextProps & { missionId: string }) {
  return (
    <p className="text-sm leading-6 whitespace-pre-wrap break-words">{mentionedText(props)}</p>
  );
}
