import type { PromptMention } from "@chef/domain";

export type Prompt = {
  readonly text: string;
  readonly mentions: ReadonlyArray<PromptMention>;
};

export const emptyPrompt: Prompt = { text: "", mentions: [] };

export const promptLimit = 16_384;

export function editPrompt(prompt: Prompt, text: string): Prompt {
  if (text === prompt.text) return prompt;
  const before = prompt.text;
  const shorter = Math.min(before.length, text.length);
  let start = 0;

  while (start < shorter && before[start] === text[start]) start += 1;
  let tail = 0;

  while (
    tail < shorter - start &&
    before[before.length - 1 - tail] === text[text.length - 1 - tail]
  )
    tail += 1;

  const removedUntil = before.length - tail;
  const shift = text.length - before.length;

  return {
    text,
    mentions: prompt.mentions.flatMap((mention) => {
      if (mention.end <= start) return [mention];
      if (mention.start >= removedUntil)
        return [{ ...mention, start: mention.start + shift, end: mention.end + shift }];

      return [];
    }),
  };
}

const triggers = ["@", "!", "/", "#"] as const;

export type Trigger = (typeof triggers)[number];

export type MentionQuery = {
  readonly trigger: Trigger;
  readonly query: string;
  readonly start: number;
  readonly end: number;
};

export function mentionQuery(prompt: Prompt, cursor: number): MentionQuery | null {
  const match = /(?:^|\s)([@!/#])([^\s@!#]*)$/.exec(prompt.text.slice(0, cursor));
  const trigger = triggers.find((known) => known === match?.[1]);

  if (!match || !trigger) return null;
  const query = match[2] ?? "";
  const start = cursor - query.length - 1;

  if (prompt.mentions.some((mention) => start < mention.end && cursor > mention.start)) return null;

  return { trigger, query, start, end: cursor };
}

export function insertMention(
  prompt: Prompt,
  at: Pick<MentionQuery, "start" | "end">,
  label: string,
  target: PromptMention["target"],
): Prompt {
  const text = `${prompt.text.slice(0, at.start)}${label} ${prompt.text.slice(at.end)}`;
  const edited = editPrompt(prompt, text);
  const mention: PromptMention = { start: at.start, end: at.start + label.length, target };

  return {
    text,
    mentions: [
      ...edited.mentions.filter(
        (known) => known.end <= mention.start || known.start >= mention.end,
      ),
      mention,
    ].toSorted((left, right) => left.start - right.start),
  };
}

export function trimmed(prompt: Prompt): Prompt {
  const lead = prompt.text.length - prompt.text.trimStart().length;

  return {
    text: prompt.text.trim(),
    mentions: prompt.mentions.map((mention) => ({
      ...mention,
      start: mention.start - lead,
      end: mention.end - lead,
    })),
  };
}
