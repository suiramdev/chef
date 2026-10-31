import type { MessageAttachment, PromptMention, Repository } from "@chef/domain";
import { ComposerMention } from "@chef/ui/components/composer";
import type { ReactNode } from "react";

import { sentMention } from "../../../shared/ui/prompt-composer";
import { ImageMention } from "./MessageAttachments";

export function UserMessageText({
  threadId,
  attachments,
  text,
  mentions,
  repositories,
}: {
  threadId: string;
  attachments: ReadonlyArray<MessageAttachment>;
  text: string;
  mentions: ReadonlyArray<PromptMention>;
  repositories: ReadonlyArray<Repository>;
}) {
  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const { start, end, target } of mentions.toSorted((a, b) => a.start - b.start)) {
    if (start < cursor || end > text.length || start >= end) continue;
    if (start > cursor) parts.push(text.slice(cursor, start));
    const chip = text.slice(start, end);

    const mention = sentMention(target, chip, repositories, attachments);
    const image =
      target.type === "attachment"
        ? attachments.find(
            (item) => item.id === target.attachmentId && item.mediaType.startsWith("image/"),
          )
        : undefined;

    parts.push(
      image ? (
        <ImageMention key={start} threadId={threadId} attachment={image} mention={mention} />
      ) : (
        <ComposerMention key={start} mention={mention} />
      ),
    );

    cursor = end;
  }

  parts.push(text.slice(cursor));

  return <p className="text-sm leading-6 whitespace-pre-wrap break-words">{parts}</p>;
}
