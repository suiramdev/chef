import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import type { Database } from "@chef/database";
import { draftBodyLimit, draftTitleLimit, type DraftAssist } from "@chef/domain";
import type { ImproveDraftCommand } from "@chef/protocol";
import { Option, Schema } from "effect";

import { AgentAccountError, type AgentAccountManager } from "../agents/accounts";
import { EngineOptionUnsupported } from "../engines/options";
import { ThreadError } from "../threads/errors";
import { type ThreadManager } from "../threads/thread-manager";
import { makeGenerate, type Generate } from "./generation";
import { describe } from "./rephrase";
import { GenerationRequests, type GenerationRequestsConfig } from "./requests";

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

type ImprovedDraft = { markdown: string; title: string | null };

type Job = Omit<Extract<DraftAssist, { status: "working" }>, "status">;

const tooLong = "The AI's version is longer than 16,384 characters. Ask for something shorter.";

const shuttingDown = "The local service is shutting down.";

const selectionChanged =
  "The selected text changed while the AI was working, so nothing was applied. Select it again and retry.";

export interface DraftAssistantEvents {
  changed(): Promise<void>;
  reportError(cause: unknown): void;
}

export class DraftAssistant {
  private readonly requests = new GenerationRequests(draftRequests);
  private readonly generate: Generate;
  private readonly jobs = new Map<string, DraftAssist>();
  private readonly running = new Set<Promise<void>>();
  private closed = false;

  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly threads: ThreadManager,
    private readonly events: DraftAssistantEvents,
  ) {
    this.generate = makeGenerate(database);
  }

  assists(): ReadonlyArray<DraftAssist> {
    return [...this.jobs.values()];
  }

  // SAFETY: the job outlives the request that started it; its state lives here until Stop, Done, a newer job or the draft's deletion replaces it, and a daemon restart drops it.
  async start(command: ImproveDraftCommand): Promise<void> {
    const job: Job = {
      draftId: command.draftId,
      requestId: command.requestId,
      instruction: command.instruction,
      selection: command.selection?.trim() ? command.selection : null,
    };

    const { drafts } = await this.database.snapshot();

    if (!drafts.some((draft) => draft.id === job.draftId))
      throw new ThreadError("This draft no longer exists.");

    if (this.closed) throw new ThreadError(shuttingDown);
    if (this.jobs.get(job.draftId)?.status === "working")
      throw new ThreadError(draftRequests.messages.busy);

    this.jobs.set(job.draftId, { status: "working", ...job });

    const run: Promise<void> = this.requests
      .run(job.requestId, async (signal) => this.write(job, await this.improve(command, signal)))
      .then(
        (next) => next,
        (failure): DraftAssist => ({
          status: "failed",
          ...job,
          message: this.messageOf(failure),
        }),
      )
      .then((next) => this.settle(job, next))
      .catch((cause) => this.events.reportError(cause))
      .finally(() => this.running.delete(run));

    this.running.add(run);
  }

  cancel(requestId: string): boolean {
    const assist = [...this.jobs.values()].find((item) => item.requestId === requestId);

    if (!assist) return false;
    this.jobs.delete(assist.draftId);

    if (assist.status === "working") this.requests.cancel(requestId);

    return true;
  }

  forget(draftId: string): void {
    const assist = this.jobs.get(draftId);

    if (assist) this.cancel(assist.requestId);
  }

  close(): Promise<void> {
    this.closed = true;
    this.jobs.clear();
    this.requests.close();

    return Promise.allSettled(this.running).then(() => undefined);
  }

  private messageOf(failure: Error): string {
    if (
      failure instanceof ThreadError ||
      failure instanceof AgentAccountError ||
      failure instanceof EngineOptionUnsupported
    )
      return failure.message;

    this.events.reportError(failure);

    return draftRequests.messages.failed;
  }

  private async settle(job: Job, next: DraftAssist | null): Promise<void> {
    if (this.closed || this.jobs.get(job.draftId)?.requestId !== job.requestId) return;

    if (next === null) this.jobs.delete(job.draftId);
    else this.jobs.set(job.draftId, next);

    await this.events.changed();
  }

  // SAFETY: the result lands on the body stored now, not the one sent with the request; a selection is replaced only where it still appears exactly once.
  private async write(job: Job, improved: ImprovedDraft): Promise<DraftAssist | null> {
    const { drafts } = await this.database.snapshot();
    const draft = drafts.find((item) => item.id === job.draftId);

    if (!draft || this.jobs.get(job.draftId)?.requestId !== job.requestId) return null;

    let body = improved.markdown;

    if (job.selection !== null) {
      const at = draft.body.indexOf(job.selection);

      if (at === -1 || draft.body.includes(job.selection, at + 1))
        throw new ThreadError(selectionChanged);

      body =
        draft.body.slice(0, at) + improved.markdown + draft.body.slice(at + job.selection.length);

      if (body.length > draftBodyLimit) throw new ThreadError(tooLong);
    }

    const title = improved.title ?? draft.title;

    if (!(await this.database.updateDraft(job.draftId, { title, body }))) return null;

    return {
      status: "applied",
      ...job,
      previous: { title: draft.title, body: draft.body },
      retitled: improved.title !== null,
    };
  }

  private async improve(command: ImproveDraftCommand, signal: AbortSignal): Promise<ImprovedDraft> {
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

    if (markdown.length > draftBodyLimit) throw new ThreadError(tooLong);

    const title = decoded.value.title?.trim() || null;

    if (title !== null && title.length > draftTitleLimit)
      throw new ThreadError(
        `The AI's title is longer than ${draftTitleLimit} characters. Ask for something shorter.`,
      );

    return { markdown, title: title === command.title.trim() ? null : title };
  }
}
