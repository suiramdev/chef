import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import type { Database } from "@chef/database";
import type { ThreadWorkspace } from "@chef/domain";
import type { GenerateCommitMessageCommand } from "@chef/protocol";
import { Effect, Option, Schema } from "effect";

import type { AgentAccountManager } from "./agent-accounts";
import { runAgent } from "./agents";
import { changedFiles, git, gitText, workingText } from "./changes";
import { ConversationError } from "./conversations";
import { attempt, runPromise } from "./errors";

const generationTimeout = 90_000;
const diffLimit = 48_000;
const newFileLimit = 4_000;
const maxDiffBytes = 16 * 1024 * 1024;

const Written = Schema.Struct({ subject: Schema.String, body: Schema.String });

const writtenSchema = {
  type: "object",
  additionalProperties: false,
  required: ["subject", "body"],
  properties: {
    subject: { type: "string", minLength: 1, maxLength: 200 },
    body: { type: "string" },
  },
};

const diffOptions = ["--no-color", "--no-ext-diff", "--find-renames", "--unified=2"];

function clip(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit)}\n[… truncated]`;
}

async function readDiff(
  workspace: ThreadWorkspace,
  staged: boolean,
  signal: AbortSignal,
): Promise<{ stat: string; diff: string }> {
  const path = workspace.workspacePath;
  const read = (args: string[]) =>
    runPromise(
      attempt(() => git(path, args, signal, maxDiffBytes, 15_000)).pipe(
        Effect.map((output) => output.toString("utf8").trim()),
        Effect.orElseSucceed(() => ""),
      ),
    );

  const ranges = staged
    ? [["--cached"]]
    : (await gitText(path, ["rev-parse", "--verify", "--quiet", "HEAD"], signal))
      ? [["HEAD"]]
      : [["--cached"], []];

  const stats: string[] = [];
  const diffs: string[] = [];

  for (const range of ranges) {
    stats.push(await read(["diff", ...range, ...diffOptions, "--stat=100"]));
    diffs.push(await read(["diff", ...range, ...diffOptions]));
  }

  return {
    stat: stats.filter(Boolean).join("\n"),
    diff: diffs.filter(Boolean).join("\n"),
  };
}

export class CommitMessageWriter {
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

  async write(command: GenerateCommitMessageCommand): Promise<string> {
    if (this.active.has(command.requestId))
      throw new ConversationError("A commit message is already being written.");

    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        controller.abort(
          new ConversationError("The AI took too long. Try again or pick a faster model."),
        ),
      generationTimeout,
    );

    this.active.set(command.requestId, controller);

    return runPromise(
      attempt(async () => {
        const snapshot = await this.database.snapshot();
        const thread = snapshot.threads.find((item) => item.id === command.threadId);

        const workspace = thread?.workspaces.find(
          (item) => item.repositoryId === command.repositoryId,
        );

        if (!thread || !workspace)
          throw new ConversationError("This Thread has no such Repository workspace.");

        const { signal } = controller;
        const files = await changedFiles(workspace, signal);
        const staged = files.some((file) => file.staged);
        const included = files.filter((file) => file.staged === staged);

        if (included.length === 0) throw new ConversationError("There's nothing to commit.");

        const { stat, diff } = await readDiff(workspace, staged, signal);
        const untracked = staged ? [] : included.filter((file) => file.status === "untracked");
        const newFiles: string[] = [];
        let budget = diffLimit - Math.min(diff.length, diffLimit);

        for (const file of untracked) {
          const text = budget > 0 ? await workingText(workspace.workspacePath, file) : null;
          const shown = text === null ? null : clip(text, Math.min(newFileLimit, budget));

          budget -= shown?.length ?? 0;
          newFiles.push(
            shown === null
              ? `--- new file ${file.path} (content not shown)`
              : `--- new file ${file.path}\n${shown}`,
          );
        }

        const history = await gitText(
          workspace.workspacePath,
          ["log", "-12", "--no-merges", "--format=%s"],
          signal,
        );

        const claude = snapshot.agentAccounts.filter(
          (account) => account.enabled && account.harnessId === "claude",
        );

        const account =
          claude.find((item) => item.id === thread.agentAccountId) ?? claude[0] ?? null;

        if (!account)
          throw new ConversationError(
            "Add or turn on a Claude Code account in Settings to write commit messages with AI.",
          );

        const agent = await this.accounts.resolve(account.id);
        const scratch = join(this.dataDirectory, "commit-message");
        await mkdir(scratch, { recursive: true, mode: 0o700 });
        const draft = command.draft.trim();

        const instructions = [
          "You write the Git commit message for the changes below.",
          history
            ? "Match the conventions of the repository's recent commits: format (for example a `type(scope): ` prefix), language, capitalization and tense."
            : "Use a short imperative subject, in English unless the changes clearly use another language.",
          "The subject is one line of at most 72 characters, with no trailing period. Say what the change does for its user or codebase, not which files it touches.",
          "The body is optional: leave it empty for small, self-explanatory changes. Otherwise explain what changed and why in a few short paragraphs or `-` bullets, wrapped at 72 columns. Don't list every file, don't invent motives the diff doesn't show.",
          "No markdown headings, no code fences, no trailers such as Co-Authored-By or Signed-off-by.",
          ...(draft
            ? [
                "The developer started writing this message. Keep its intent and any detail it gives, and improve the rest:",
                "<draft>",
                draft,
                "</draft>",
              ]
            : []),
          "Return only the structured result. Do not use tools.",
          ...(history ? ["<recent-commits>", history, "</recent-commits>"] : []),
          `<branch>${workspace.branch ?? "detached HEAD"}</branch>`,
          "<files>",
          ...included.map(
            (file) =>
              `${file.status} ${file.originalPath ? `${file.originalPath} → ` : ""}${file.path}`,
          ),
          "</files>",
          "<changes>",
          stat,
          clip(diff, diffLimit),
          ...newFiles,
          "</changes>",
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
          cwd: await realpath(scratch),
          directories: [],
          resume: null,
          signal,
          schema: writtenSchema,
          prompt: instructions.join("\n"),
          onUsage: async (report) => {
            if (report) await this.database.recordRephraseUsage(report);
          },
          onApproval: async () => ({
            decision: "deny",
            message: "Writing a commit message can't use tools.",
            interrupt: true,
          }),
        });

        const decoded = Schema.decodeUnknownOption(Written)(result.structuredOutput);
        const subject = Option.isSome(decoded)
          ? decoded.value.subject.replace(/\s+/g, " ").trim()
          : "";

        if (Option.isNone(decoded) || !subject)
          throw new ConversationError("The AI returned an unexpected result. Try again.");

        const body = decoded.value.body.trim();

        return body ? `${subject}\n\n${body}` : subject;
      }).pipe(
        Effect.catchAll((cause) =>
          Effect.fail(
            controller.signal.aborted && controller.signal.reason instanceof ConversationError
              ? controller.signal.reason
              : cause instanceof Error && cause.constructor === Error
                ? new ConversationError(
                    cause.message || "Couldn't write a commit message. Try again.",
                  )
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
