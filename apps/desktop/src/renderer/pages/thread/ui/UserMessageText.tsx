import type { PromptMention, Repository } from "@chef/domain";
import { ComposerMention } from "@chef/ui/components/composer";
import type { ReactNode } from "react";

import { sentMention } from "../../../shared/ui/prompt-composer";

export function UserMessageText({
  text,
  mentions,
  repositories,
}: {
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

    parts.push(<ComposerMention key={start} mention={sentMention(target, chip, repositories)} />);

    cursor = end;
  }

  parts.push(text.slice(cursor));

  return <p className="text-sm leading-6 whitespace-pre-wrap break-words">{parts}</p>;
}
