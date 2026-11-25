import type { MessageAttachment, MessageContext, PromptMention, Repository } from "@chef/domain";
import { ComposerMention } from "@chef/ui/components/composer";
import type { ReactNode } from "react";

import { sentMention } from "../../../shared/ui/prompt-composer";
import { ImageMention } from "./MessageAttachments";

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

    const mention = sentMention(target, chip, repositories, attachments);
    const image =
      missionId && target.type === "attachment"
        ? attachments.find(
            (item) => item.id === target.attachmentId && item.mediaType.startsWith("image/"),
          )
        : undefined;

    parts.push(
      missionId && image ? (
        <ImageMention key={start} missionId={missionId} attachment={image} mention={mention} />
      ) : (
        <ComposerMention key={start} mention={mention} variant="link" />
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
