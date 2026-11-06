import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import type { Database } from "@chef/database";
import { draftBodyLimit, draftTitleLimit } from "@chef/domain";
import type { ImproveDraftCommand } from "@chef/protocol";
import { Option, Schema } from "effect";

import type { AgentAccountManager } from "./agent-accounts";
import { describe } from "./rephrase";
import { ThreadError, type ThreadManager } from "./threads";
import { makeGenerate, type Generate } from "./threads/Generation";
import { GenerationRequests, type GenerationRequestsConfig } from "./threads/GenerationRequests";

export const draftRequests: GenerationRequestsConfig = {
  timeout: 180_000,
  messages: {
    busy: "This draft is already being improved.",
    stopped: "Stopped.",
    timedOut: "The AI took too long. Try a narrower request or a faster model.",
    failed: "Couldn't improve the draft. Try again.",
  },
};

const readOnlyTools = ["Read", "Grep", "Glob"] as const;

const Improved = Schema.Struct({ markdown: Schema.String, title: Schema.NullOr(Schema.String) });

const improvedSchema = {
  type: "object",
  additionalProperties: false,
  required: ["markdown", "title"],
  properties: {
    markdown: { type: "string", minLength: 1 },
    // SAFETY: Pi validates submit_result against this schema and asks the model to retry, so the title length is checked after decoding to report it instead.
    title: { type: ["string", "null"] },
  },
};

export type ImprovedDraft = { markdown: string; title: string | null };

export class DraftAssistant {
  private readonly requests = new GenerationRequests(draftRequests);
  private readonly generate: Generate;

  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly threads: ThreadManager,
  ) {
    this.generate = makeGenerate(database);
  }

  cancel(requestId: string): void {
    this.requests.cancel(requestId);
  }

  close(): void {
    this.requests.close();
  }

  improve(command: ImproveDraftCommand): Promise<ImprovedDraft> {
    return this.requests.run(command.requestId, async (signal) => {
      const { projects } = await this.database.snapshot();
      const project = projects.find((item) => item.id === command.projectId);

      if (!project) throw new ThreadError("This project no longer exists.", "project");

      const agent = await this.accounts.resolve(command.agentAccountId);
      const model = command.model ?? agent.defaultModel;
      const effort = command.effort ?? (model === agent.defaultModel ? agent.defaultEffort : null);

      const mentions = command.context?.mentions ?? [];
      const attached = await this.threads.stagedAttachments(command.context?.attachmentIds ?? []);

      const primary = project.repositories[0]?.repositoryPath;

      const scratch = join(this.dataDirectory, "draft-assistant");
      await mkdir(scratch, { recursive: true, mode: 0o700 });
      const selection = command.selection?.trim() ? command.selection : null;

      const instructions = [
        "You help a developer write a feature draft: a markdown spec that will later be sent to an AI coding agent as its mission.",
        primary
          ? "You can read the project's code with Read, Grep and Glob. Use them when they make the draft more accurate: real file and module names, existing patterns, what already exists. Never modify anything, never invent files or APIs you haven't seen."
          : "You can't read any code for this project: work from the draft alone and never invent files or APIs.",
        "Apply the developer's instruction. Write in the same language as the draft. Keep every concrete detail that the instruction doesn't ask you to change. Stay concise and use markdown (headings, lists, `- [ ]` checklists, code) only where it helps.",
        "Don't implement the feature or answer as a thread: return only the new markdown.",
        selection
          ? "Rewrite only the selected excerpt. Return the replacement for that excerpt alone in `markdown`; the rest of the draft is context."
          : "Rewrite the whole draft and return the complete new draft in `markdown`.",
        selection
          ? `Return a new plain-text title (at most ${draftTitleLimit} characters, no markdown) in \`title\` only when the instruction explicitly asks to rename or retitle the draft; otherwise return null.`
          : `Return a new plain-text title (at most ${draftTitleLimit} characters, no markdown) in \`title\` only when the instruction asks for one or your rewrite makes the current title inaccurate; otherwise return null.`,
        ...(mentions.length
          ? [
              "The instruction mentions:",
              ...mentions.map(
                (mention) =>
                  `- ${JSON.stringify(command.instruction.slice(mention.start, mention.end))} is ${describe(mention.target)}`,
              ),
            ]
          : []),
        ...(attached.images.length
          ? [
              "The images included with this message come with the instruction. Use what they show when they make the draft more precise.",
            ]
          : []),
        ...(attached.others.length
          ? [
              "The instruction also comes with these attached files, which you can't see: refer to them by name when relevant.",
              ...attached.others.map((attachment) => `- ${attachment.name}`),
            ]
          : []),
        "<instruction>",
        command.instruction.trim(),
        "</instruction>",
        "<title>",
        command.title,
        "</title>",
        "<draft>",
        command.body,
        "</draft>",
        ...(selection ? ["<selection>", selection, "</selection>"] : []),
      ];

      const result = await this.generate({
        kind: "draft",
        agent,
        model,
        effort,
        cwd: primary ? await realpath(primary) : await realpath(scratch),
        signal,
        tools: primary ? readOnlyTools : [],
        schema: improvedSchema,
        prompt: instructions.join("\n"),
        images: attached.images,
        toolDenial: { message: "The draft assistant can only read code." },
      });

      const decoded = Schema.decodeUnknownOption(Improved)(result.structuredOutput);

      if (Option.isNone(decoded) || !decoded.value.markdown.trim())
        throw new ThreadError("The AI returned an unexpected result. Try again.");

      const markdown = decoded.value.markdown.trim();

      if (markdown.length > draftBodyLimit)
        throw new ThreadError(
          "The AI's version is longer than 16,384 characters. Ask for something shorter.",
        );

      const title = decoded.value.title?.trim() || null;

      if (title !== null && title.length > draftTitleLimit)
        throw new ThreadError(
          `The AI's title is longer than ${draftTitleLimit} characters. Ask for something shorter.`,
        );

      return { markdown, title: title === command.title.trim() ? null : title };
    });
  }
}
