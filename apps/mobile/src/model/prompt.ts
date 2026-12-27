import {
  attachmentMention,
  type MentionData,
  type MentionedValue,
  payloadOf,
  sentMention,
} from "@chef/client-runtime/mentions";
import type { MentionTarget, PromptMention, Repository } from "@chef/domain";

export type Prompt = {
  readonly text: string;
  readonly mentions: ReadonlyArray<PromptMention>;
};

export type MentionQuery = {
  readonly trigger: "@" | "!" | "/" | "#";
  readonly query: string;
};

type AttachedFile = {
  readonly localId: string;
  readonly name: string;
  readonly mediaType: string;
  readonly size: number;
};

export const emptyPrompt: Prompt = { text: "", mentions: [] };

export function fileMention({ localId, ...file }: AttachedFile): MentionData {
  return attachmentMention({ key: localId, ...file }, localId);
}

export function editorValue(
  { text, mentions }: Prompt,
  repositories: ReadonlyArray<Repository>,
  files: ReadonlyArray<AttachedFile>,
): MentionedValue {
  return {
    text,
    mentions: mentions.map(({ start, end, target }) => {
      const words = text.slice(start, end);
      const file =
        target.type === "attachment"
          ? files.find(({ localId }) => localId === target.attachmentId)
          : undefined;

      return {
        start,
        end,
        mention: {
          ...(file ? fileMention(file) : sentMention(target, words, repositories)),
          text: words,
        },
      };
    }),
  };
}

export function promptOf({ text, mentions }: MentionedValue): Prompt {
  return {
    text,
    mentions: mentions.map(({ start, end, mention }) => ({
      start,
      end,
      target: payloadOf(mention).target,
    })),
  };
}

export const samePrompt = (left: Prompt, right: Prompt) =>
  left.text === right.text &&
  left.mentions.length === right.mentions.length &&
  left.mentions.every((mention, index) => {
    const other = right.mentions[index];

    return mention.start === other?.start && mention.end === other.end;
  });

export function withMention(prompt: Prompt, mention: MentionData): Prompt {
  const lead = prompt.text && !/\s$/.test(prompt.text) ? `${prompt.text} ` : prompt.text;

  return {
    text: `${lead}${mention.text} `,
    mentions: [
      ...prompt.mentions,
      {
        start: lead.length,
        end: lead.length + mention.text.length,
        target: payloadOf(mention).target,
      },
    ],
  };
}

export function withoutMention(prompt: Prompt, removed: PromptMention): Prompt {
  const end = prompt.text[removed.end] === " " ? removed.end + 1 : removed.end;
  const shift = end - removed.start;

  return {
    text: prompt.text.slice(0, removed.start) + prompt.text.slice(end),
    mentions: prompt.mentions
      .filter((mention) => mention !== removed)
      .map((mention) =>
        mention.start >= end
          ? { ...mention, start: mention.start - shift, end: mention.end - shift }
          : mention,
      ),
  };
}

export const attachedId = (target: MentionTarget) =>
  target.type === "attachment" ? target.attachmentId : undefined;

export function withFilesOnly(prompt: Prompt, localIds: ReadonlyArray<string>): Prompt {
  const missing = prompt.mentions.find(({ target }) => {
    const id = attachedId(target);

    return id !== undefined && !localIds.includes(id);
  });

  return missing ? withFilesOnly(withoutMention(prompt, missing), localIds) : prompt;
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
