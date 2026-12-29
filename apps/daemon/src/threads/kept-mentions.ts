import type { PromptMention } from "@chef/domain";

export function keptMentions(
  mentions: ReadonlyArray<PromptMention>,
  before: string,
  after: string,
): ReadonlyArray<PromptMention> {
  if (before === after) return mentions;
  let from = 0;

  return mentions.flatMap((mention) => {
    const label = before.slice(mention.start, mention.end);
    const start = after.indexOf(label, from);

    if (start === -1) return [];
    from = start + label.length;

    return [{ ...mention, start, end: from }];
  });
}
