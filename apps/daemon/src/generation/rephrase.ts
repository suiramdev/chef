import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import type { Database } from "@chef/database";
import type { MentionTarget, PromptMention } from "@chef/domain";
import type { RephrasedMention, RephrasePromptCommand } from "@chef/protocol";
import { Option, Schema } from "effect";

import type { AgentAccountManager } from "../agents/accounts";
import { EngineRegistry } from "../engines/registry";
import { ThreadError } from "../threads/errors";
import { forgeItemName } from "../threads/prompt-assembler";
import { type ThreadManager } from "../threads/thread-manager";
import { makeGenerate, type Generate } from "./generation";
import { GenerationRequests, type GenerationRequestsConfig } from "./requests";

const promptLimit = 16384;

export const rephraseRequests: GenerationRequestsConfig = {
  timeout: 90_000,
  messages: {
    busy: "This prompt is already being rephrased.",
    stopped: "Rephrasing stopped.",
    timedOut: "Rephrasing took too long. Try again or pick a faster model.",
    failed: "Couldn't rephrase the prompt. Try again.",
  },
};

const Rephrased = Schema.Struct({ prompt: Schema.String });

const rephrasedSchema = {
  type: "object",
  additionalProperties: false,
  required: ["prompt"],
  properties: { prompt: { type: "string", minLength: 1 } },
};

const token = (index: number) => `⟦${index + 1}⟧`;
const tokenPattern = /⟦(\d+)⟧/g;

export function describe(target: MentionTarget): string {
  if (target.type === "skill") return `the skill "${target.name}"`;
  if (target.type === "connector") return `the connector "${target.name}"`;
  if (target.type === "file" || target.type === "folder")
    return `the ${target.type} ${target.path}`;

  if (target.type === "mission") return "another thread mission";
  if (target.type === "project") return "a Chef project";
  if (target.type === "forge-item")
    return `the ${forgeItemName(target)} ${JSON.stringify(target.title)}`;

  if (target.type === "message") return "an earlier message being replied to";
  if (target.type === "attachment") return "an attached file";
  if (target.type === "bot" || target.type === "assistant")
    return "an agent the message is addressed to";

  return "a repository";
}

export function maskMentions(prompt: string, mentions: ReadonlyArray<PromptMention>): string {
  let masked = "";
  let cursor = 0;

  mentions.forEach((mention, index) => {
    masked += prompt.slice(cursor, mention.start) + token(index);
    cursor = mention.end;
  });

  return masked + prompt.slice(cursor);
}

export function unmaskMentions(
  rewritten: string,
  original: string,
  mentions: ReadonlyArray<PromptMention>,
): { prompt: string; mentions: RephrasedMention[] } {
  const restored: RephrasedMention[] = [];
  let prompt = "";
  let cursor = 0;

  for (const match of rewritten.matchAll(tokenPattern)) {
    prompt += rewritten.slice(cursor, match.index);
    cursor = match.index + match[0].length;
    const source = Number(match[1]) - 1;
    const mention = mentions[source];

    if (!mention) continue;
    const start = prompt.length;
    prompt += original.slice(mention.start, mention.end);
    restored.push({ start, end: prompt.length, source });
  }

  return { prompt: prompt + rewritten.slice(cursor), mentions: restored };
}

export class PromptRephraser {
  private readonly requests = new GenerationRequests(rephraseRequests);
  private readonly generate: Generate;

  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly threads: ThreadManager,
  ) {
    this.generate = makeGenerate(database);
  }

  cancel(rephraseId: string): void {
    this.requests.cancel(rephraseId);
  }

  close(): void {
    this.requests.close();
  }

  rephrase(
    command: RephrasePromptCommand,
  ): Promise<{ prompt: string; mentions: RephrasedMention[] }> {
    return this.requests.run(command.rephraseId, async (signal) => {
      let previousEnd = 0;

      for (const { start, end } of command.context.mentions) {
        if (start < previousEnd || end <= start || end > command.prompt.length)
          throw new ThreadError(
            "Place each mention inside the prompt without overlapping another.",
            "context",
          );

        previousEnd = end;
      }

      const { rephraseSettings: settings } = await this.database.snapshot();

      if (!settings.enabled)
        throw new ThreadError("Rephrasing is turned off. Turn it on in Settings.", "prompt");

      const agent = await this.accounts.resolve(command.agentAccountId);

      const model = settings.model ?? agent.defaultModel;
      const effort = settings.effort ?? (settings.model === null ? agent.defaultEffort : null);

      const attached = await this.threads.stagedAttachments(command.context.attachmentIds);

      const images = settings.includeImages ? attached.images : [];
      const mentions = command.context.mentions;
      const directory = join(this.dataDirectory, "rephrase");
      await mkdir(directory, { recursive: true, mode: 0o700 });

      const instructions = [
        "You rewrite a prompt that a developer is about to send to an AI coding agent, so the agent understands it better.",
        "Make the goal, scope, constraints and expected result explicit and unambiguous. Fix spelling and grammar. Use short paragraphs or lists only when they make the request clearer.",
        "Write in the same language as the original prompt. Keep its meaning and every concrete detail (names, paths, values, error messages). Never invent requirements, files or facts the prompt or its images don't support. Stay concise: don't pad.",
        "Don't answer, plan or execute the request: only rewrite it, addressed to the agent as the original is.",
        ...(mentions.length
          ? [
              "Tokens such as ⟦1⟧ stand for mentions; keep each token exactly as written, placed where it belongs in the new text:",
              ...mentions.map(
                (mention, index) =>
                  `- ${token(index)} is ${JSON.stringify(command.prompt.slice(mention.start, mention.end))}, ${describe(mention.target)}`,
              ),
            ]
          : []),
        ...(images.length
          ? [
              "The images included with this message are attached to the prompt. Use what they show to make the prompt precise (for example, name the screen, component or error they show), without describing them at length.",
            ]
          : []),
        ...(attached.others.length || (!settings.includeImages && attached.images.length)
          ? [
              "The prompt also comes with these attached files, which you can't see: refer to them by name when relevant.",
              ...attached.others.map((attachment) => `- ${attachment.name}`),
            ]
          : []),
        ...(settings.instructions.trim()
          ? ["Follow these additional instructions from the user:", settings.instructions.trim()]
          : []),
        "Return only the structured result. Do not use tools.",
        "<prompt>",
        maskMentions(command.prompt, mentions),
        "</prompt>",
      ];

      const result = await this.generate({
        kind: "rephrase",
        agent,
        model,
        effort,
        cwd: await realpath(directory),
        signal,
        schema: rephrasedSchema,
        prompt: instructions.join("\n"),
        images,
        toolDenial: { message: "Rephrasing can't use tools.", interrupt: true },
      });

      const decoded = Schema.decodeUnknownOption(Rephrased)(result.structuredOutput);

      if (Option.isNone(decoded))
        throw new ThreadError(
          `${EngineRegistry.displayName(agent.account.harnessId)} returned an unexpected result. Try again.`,
        );

      const rewritten = decoded.value.prompt;
      const restored = unmaskMentions(rewritten.trim(), command.prompt, mentions);

      if (!restored.prompt.trim())
        throw new ThreadError(
          `${EngineRegistry.displayName(agent.account.harnessId)} returned an empty prompt. Try again.`,
          "prompt",
        );

      if (restored.prompt.length > promptLimit)
        throw new ThreadError(
          "The rephrased prompt is longer than 16,384 characters. Shorten your prompt and try again.",
          "prompt",
        );

      return restored;
    });
  }
}
