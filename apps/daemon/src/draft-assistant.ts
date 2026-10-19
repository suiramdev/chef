import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import type { Database } from "@chef/database";
import { draftBodyLimit } from "@chef/domain";
import type { ImproveDraftCommand } from "@chef/protocol";
import { Effect, Option, Schema } from "effect";

import type { AgentAccountManager } from "./agent-accounts";
import { runAgent } from "./agents";
import { ConversationError } from "./conversations";
import { attempt, runPromise } from "./errors";

const improvementTimeout = 180_000;
const readOnlyTools = ["Read", "Grep", "Glob"] as const;

const Improved = Schema.Struct({ markdown: Schema.String });

const improvedSchema = {
  type: "object",
  additionalProperties: false,
  required: ["markdown"],
  properties: { markdown: { type: "string", minLength: 1 } },
};

export class DraftAssistant {
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
    private readonly accounts: AgentAccountManager,
  ) {}

  cancel(requestId: string): void {
    this.active.get(requestId)?.abort(new ConversationError("Stopped."));
  }

  close(): void {
    for (const controller of this.active.values())
      controller.abort(new ConversationError("The local service is shutting down."));
  }

  async improve(command: ImproveDraftCommand): Promise<string> {
    if (this.active.has(command.requestId))
      throw new ConversationError("This draft is already being improved.");

    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        controller.abort(
          new ConversationError("The AI took too long. Try a narrower request or a faster model."),
        ),
      improvementTimeout,
    );

    this.active.set(command.requestId, controller);

    return runPromise(
      attempt(async () => {
        const { projects } = await this.database.snapshot();
        const project = projects.find((item) => item.id === command.projectId);

        if (!project) throw new ConversationError("This project no longer exists.", "project");

        const agent = await this.accounts.resolve(command.agentAccountId);
        const [primary, ...others] = project.repositories.map(
          (repository) => repository.repositoryPath,
        );

        const scratch = join(this.dataDirectory, "draft-assistant");
        await mkdir(scratch, { recursive: true, mode: 0o700 });
        const selection = command.selection?.trim() ? command.selection : null;

        const instructions = [
          "You help a developer write a feature draft: a markdown spec that will later be sent to an AI coding agent as its task.",
          primary
            ? "You can read the project's code with Read, Grep and Glob. Use them when they make the draft more accurate: real file and module names, existing patterns, what already exists. Never modify anything, never invent files or APIs you haven't seen."
            : "You can't read any code for this project: work from the draft alone and never invent files or APIs.",
          "Apply the developer's instruction. Write in the same language as the draft. Keep every concrete detail that the instruction doesn't ask you to change. Stay concise and use markdown (headings, lists, `- [ ]` checklists, code) only where it helps.",
          "Don't implement the feature or answer as a chat: return only the new markdown.",
          selection
            ? "Rewrite only the selected excerpt. Return the replacement for that excerpt alone; the rest of the draft is context."
            : "Rewrite the whole draft and return the complete new draft.",
          "<instruction>",
          command.instruction.trim(),
          "</instruction>",
          "<draft>",
          command.body,
          "</draft>",
          ...(selection ? ["<selection>", selection, "</selection>"] : []),
        ];

        const result = await runAgent({
          harnessId: agent.account.harnessId,
          executable: agent.executable,
          environment: agent.environment,
          model: agent.defaultModel,
          effort: agent.defaultEffort,
          fastMode: false,
          launchArguments: agent.launchArguments,
          autoCompactWindow: null,
          cwd: primary ? await realpath(primary) : await realpath(scratch),
          directories: others,
          resume: null,
          signal: controller.signal,
          tools: primary ? readOnlyTools : [],
          schema: improvedSchema,
          prompt: instructions.join("\n"),
          onUsage: async (report) => {
            if (report) await this.database.recordRephraseUsage(report);
          },
          onApproval: async (request) =>
            readOnlyTools.some((tool) => tool === request.toolName)
              ? { decision: "allow" }
              : { decision: "deny", message: "The draft assistant can only read code." },
        });

        const decoded = Schema.decodeUnknownOption(Improved)(result.structuredOutput);

        if (Option.isNone(decoded) || !decoded.value.markdown.trim())
          throw new ConversationError("The AI returned an unexpected result. Try again.");

        const markdown = decoded.value.markdown.trim();

        if (markdown.length > draftBodyLimit)
          throw new ConversationError(
            "The AI's version is longer than 16,384 characters. Ask for something shorter.",
          );

        return markdown;
      }).pipe(
        Effect.catchAll((cause) =>
          Effect.fail(
            controller.signal.aborted && controller.signal.reason instanceof ConversationError
              ? controller.signal.reason
              : cause instanceof Error && cause.constructor === Error
                ? new ConversationError(cause.message || "Couldn't improve the draft. Try again.")
                : cause,
          ),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            clearTimeout(timer);
            this.active.delete(command.requestId);
          }),
        ),
      ),
    );
  }
}
