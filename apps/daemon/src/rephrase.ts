import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import type { Database } from "@chef/database";
import type { MentionTarget, PromptMention } from "@chef/domain";
import type { RephrasedMention, RephrasePromptCommand } from "@chef/protocol";
import { Effect, Option, Schema } from "effect";

import type { AgentAccountManager } from "./agent-accounts";
import { runAgent } from "./agents";
import { ConversationError, type ConversationManager } from "./conversations";
import { attempt, runPromise } from "./errors";

const rephraseTimeout = 90_000;
const promptLimit = 16384;

const Rephrased = Schema.Struct({ prompt: Schema.String });

const rephrasedSchema = {
  type: "object",
  additionalProperties: false,
  required: ["prompt"],
  properties: { prompt: { type: "string", minLength: 1 } },
};

const token = (index: number) => `⟦${index + 1}⟧`;
const tokenPattern = /⟦(\d+)⟧/g;

function describe(target: MentionTarget): string {
  if (target.type === "skill") return `the skill "${target.name}"`;
  if (target.type === "file" || target.type === "folder")
    return `the ${target.type} ${target.path}`;

  if (target.type === "thread") return "another conversation thread";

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
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly conversations: ConversationManager,
  ) {}

  cancel(rephraseId: string): void {
    this.active.get(rephraseId)?.abort(new ConversationError("Rephrasing stopped."));
  }

  close(): void {
    for (const controller of this.active.values())
      controller.abort(new ConversationError("The local service is shutting down."));
  }

  async rephrase(
    command: RephrasePromptCommand,
  ): Promise<{ prompt: string; mentions: RephrasedMention[] }> {
    if (this.active.has(command.rephraseId))
      throw new ConversationError("This prompt is already being rephrased.");

    let previousEnd = 0;

    for (const { start, end } of command.context.mentions) {
      if (start < previousEnd || end <= start || end > command.prompt.length)
        throw new ConversationError(
          "Place each mention inside the prompt without overlapping another.",
          "context",
        );

      previousEnd = end;
    }

    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        controller.abort(
          new ConversationError("Rephrasing took too long. Try again or pick a faster model."),
        ),
      rephraseTimeout,
    );

    this.active.set(command.rephraseId, controller);

    return runPromise(
      attempt(async () => {
        const { rephraseSettings: settings } = await this.database.snapshot();

        if (!settings.enabled)
          throw new ConversationError(
            "Rephrasing is turned off. Turn it on in Settings.",
            "prompt",
          );

        const custom = settings.agentAccountId !== null;
        const agent = await this.accounts.resolve(
          settings.agentAccountId ?? command.agentAccountId,
        );

        const model = (custom ? settings.model : null) ?? agent.defaultModel;
        const effort = custom
          ? (settings.effort ?? (settings.model === null ? agent.defaultEffort : null))
          : agent.defaultEffort;

        const attached = await this.conversations.stagedAttachments(command.context.attachmentIds);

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

        const result = await runAgent({
          harnessId: agent.account.harnessId,
          executable: agent.executable,
          environment: agent.environment,
          model,
          effort,
          fastMode: false,
          launchArguments: agent.launchArguments,
          autoCompactWindow: null,
          cwd: await realpath(directory),
          directories: [],
          resume: null,
          signal: controller.signal,
          schema: rephrasedSchema,
          prompt: instructions.join("\n"),
          images,
          onUsage: async (report) => {
            if (report) await this.database.recordRephraseUsage(report);
          },
          onApproval: async () => ({
            decision: "deny",
            message: "Rephrasing can't use tools.",
            interrupt: true,
          }),
        });

        const decoded = Schema.decodeUnknownOption(Rephrased)(result.structuredOutput);

        if (Option.isNone(decoded))
          throw new ConversationError("Claude Code returned an unexpected result. Try again.");

        const rewritten = decoded.value.prompt;
        const restored = unmaskMentions(rewritten.trim(), command.prompt, mentions);

        if (!restored.prompt.trim())
          throw new ConversationError("Claude Code returned an empty prompt. Try again.", "prompt");

        if (restored.prompt.length > promptLimit)
          throw new ConversationError(
            "The rephrased prompt is longer than 16,384 characters. Shorten your prompt and try again.",
            "prompt",
          );

        return restored;
      }).pipe(
        Effect.catchAll((cause) =>
          Effect.fail(
            controller.signal.aborted && controller.signal.reason instanceof ConversationError
              ? controller.signal.reason
              : cause instanceof Error && cause.constructor === Error
                ? new ConversationError(cause.message || "Couldn't rephrase the prompt. Try again.")
                : cause,
          ),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            clearTimeout(timer);
            this.active.delete(command.rephraseId);
          }),
        ),
      ),
    );
  }
}
