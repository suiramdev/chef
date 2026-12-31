import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { join, parse, resolve } from "node:path";

import type { Database } from "@chef/database";
import {
  botAvailableIn,
  strictestApprovalMode,
  threadApprovalMode,
  type AiFinding,
  type AiReview,
  type AiReviewReport,
  type Bot,
  type ForgeItemDetail,
  type ForgeItemTarget,
  type Repository,
  type ToolActivity,
} from "@chef/domain";
import type { Command } from "@chef/protocol";
import { Option, Result, Schema } from "effect";

import type { AgentAccountManager } from "../agents/accounts";
import { resolveDefaultBotId } from "../agents/bots";
import type { AgentRequest } from "../agents/request";
import { runAgent } from "../agents/run";
import { actOnForgeItem, forgeItem, readForgeItem } from "../forge/items";
import { cookAssistantAccount } from "../generation/cook-assistant";
import { RepositoryError } from "../projects/repositories";
import { ApprovalBroker, type ApprovalRun } from "../threads/approvals/approval-broker";
import { inside } from "../threads/approvals/path-guards";
import { ThreadError } from "../threads/errors";
import { readReport, reviewerInstructions, reviewPrompt, reviewSchema } from "./brief";
import { openReviewCheckout, removeReviewCheckout, type ReviewedPullRequest } from "./checkout";

const timeLimit = 30 * 60_000;
const linkedLimit = 5;
const linkedDocumentLimit = 8000;
const reviewerName = "Reviewer";
const readingTools = ["Read", "Grep", "Glob"] as const;

const messages = {
  stopped: "You stopped this review before it finished.",
  timedOut: "The review took longer than 30 minutes, so Chef stopped it.",
  interrupted: "Chef stopped while this review was running. Start it again.",
  shuttingDown: "The local service is shutting down.",
  failed: "The review failed. Start it again.",
};

interface ReviewRun extends ApprovalRun<ReviewRun> {
  review: AiReview;
  readonly bot: Bot | null;
  stopped: boolean;
  finished: Promise<void>;
}

interface ReviewSubject {
  readonly directory: string;
  readonly detail: ForgeItemDetail;
  readonly repository: Repository;
  readonly pullRequest: ReviewedPullRequest;
}

type Outcome = Pick<AiReview, "status" | "message" | "result" | "findings">;

type CommandInput<Type extends Command["type"]> = Omit<Extract<Command, { type: Type }>, "type">;

export interface AiReviewEvents {
  changed(review: AiReview): void;
  reportError(cause: unknown): void;
}

const itemKey = ({ provider, hostname, repository, number }: ForgeItemTarget) =>
  `${provider}:${hostname}/${repository}#${number}`.toLowerCase();

const comparable = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function reconcileFindings(
  report: Pick<AiReviewReport, "findings">,
  previous: ReadonlyArray<AiFinding>,
): ReadonlyArray<AiFinding> {
  const left = new Set(previous);
  const found = report.findings.map(({ previousId, ...finding }): AiFinding => {
    const candidates = [...left].filter(({ path }) => path === finding.path);
    const earlier =
      candidates.find(({ id }) => id === previousId) ??
      candidates.find(({ title }) => comparable(title) === comparable(finding.title));

    if (earlier) left.delete(earlier);

    return {
      ...finding,
      id: earlier?.id ?? randomUUID(),
      state: earlier?.state === "dismissed" ? "dismissed" : finding.state,
      dismissedReason: earlier?.dismissedReason ?? null,
      publishedAt: earlier?.publishedAt ?? null,
    };
  });

  const kept = [...left]
    .filter(({ state }) => state !== "resolved")
    .map((earlier): AiFinding =>
      earlier.state === "dismissed" ? earlier : { ...earlier, state: "resolved" },
    );

  return [...found, ...kept];
}

const decodeInput = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      command: Schema.optional(Schema.String),
      path: Schema.optional(Schema.String),
    }),
  ),
);

const describe = ({ toolName, operation }: ToolActivity): string =>
  `${toolName} ${operation.command ?? operation.path ?? operation.pattern ?? ""}`
    .trim()
    .slice(0, 200);

const onlyInside =
  (directory: string, cwd: string, askUser: AgentRequest["onApproval"]): typeof askUser =>
  async (request) => {
    if (request.action) return askUser(request);
    const input = Option.getOrUndefined(decodeInput(request.input));

    return input && inside(directory, resolve(cwd, input.path ?? "."))
      ? { decision: "allow" }
      : { decision: "deny", message: "A review only reads files of the change's checkout." };
  };

export class AiReviews {
  private readonly runs = new Map<string, ReviewRun>();
  private readonly publishing = new Set<string>();
  private readonly approvals: ApprovalBroker<ReviewRun>;
  private closed = false;

  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly events: AiReviewEvents,
  ) {
    this.approvals = new ApprovalBroker<ReviewRun>({
      database,
      run: (id) => this.runs.get(id),
      emit: async (run) => this.show(run, { approval: this.pendingApproval(run) }),
      mode: async (run) => {
        const mode = threadApprovalMode(await database.threadSettings());

        return run.bot ? strictestApprovalMode(run.bot.approvalMode, mode) : mode;
      },
      lease: () => null,
      saveCredentials: () => Promise.reject(new ThreadError("A review can't save credentials.")),
    });
  }

  async list(item: ForgeItemTarget): Promise<ReadonlyArray<AiReview>> {
    const reviews = await this.database.aiReviews(itemKey(item));

    return reviews.map((review) => this.runs.get(review.id)?.review ?? review);
  }

  async start({ item, botId, note, again }: CommandInput<"start-ai-review">): Promise<AiReview> {
    const running = () =>
      [...this.runs.values()].find((run) => itemKey(run.review.item) === itemKey(item));

    const active = running();

    if (active) return active.review;

    const [detail, snapshot] = await Promise.all([
      forgeItem(this.database, item),
      this.database.snapshot(),
    ]);

    const { pullRequest } = detail;

    if (!pullRequest) throw new ThreadError("Only a pull or merge request can have an AI review.");

    if (detail.state !== "open")
      throw new ThreadError("This change is no longer open, so there is nothing to review.");

    const repository = snapshot.projects
      .flatMap((project) => project.repositories)
      .find(({ id }) => id === detail.repositoryId);

    if (!repository)
      throw new ThreadError(
        "Add this repository to a project first, so Chef can check out the change.",
        "repository",
      );

    if (!again) {
      const existing = (await this.list(item)).find(
        ({ status, headCommit }) => status === "completed" && headCommit === pullRequest.headCommit,
      );

      if (existing) return existing;
    }

    const bot = this.reviewer(snapshot, botId, detail.projectId);
    const started = running();

    if (started) return started.review;
    if (this.closed) throw new ThreadError(messages.shuttingDown);

    const id = randomUUID();
    const run: ReviewRun = {
      id,
      mission: null,
      approvalMode: "auto",
      controller: new AbortController(),
      approvals: new Map(),
      children: new Map(),
      ended: false,
      agentName: bot?.name,
      bot,
      stopped: false,
      finished: Promise.resolve(),
      review: {
        id,
        item,
        agent: { id: bot?.id ?? null, name: bot?.name ?? "Pi" },
        note,
        headCommit: pullRequest.headCommit,
        runsCommands: pullRequest.headRepository?.toLowerCase() === detail.repository.toLowerCase(),
        status: "running",
        message: null,
        createdAt: new Date().toISOString(),
        endedAt: null,
        activity: "Checking out the change",
        approval: null,
        result: null,
        findings: [],
      },
    };

    this.runs.set(id, run);

    await this.save(run.review).catch((cause: unknown) => {
      this.runs.delete(id);

      return Promise.reject(cause);
    });

    const directory = join(this.dataDirectory, "reviews", id);

    run.finished = this.finish(run, { directory, detail, repository, pullRequest }).catch(
      (cause: unknown) => this.events.reportError(cause),
    );

    return run.review;
  }

  async stop(reviewId: string): Promise<AiReview> {
    const run = this.runs.get(reviewId);

    if (run) {
      run.stopped = true;
      run.controller.abort(new ThreadError(messages.stopped));
      await run.finished;
    }

    return this.stored(reviewId);
  }

  async answer(
    reviewId: string,
    approvalId: string,
    decision: "allow" | "deny",
  ): Promise<AiReview> {
    await this.approvals.respond(reviewId, approvalId, decision);

    return this.runs.get(reviewId)?.review ?? this.stored(reviewId);
  }

  async dismiss(reviewId: string, findingId: string, reason: string): Promise<AiReview> {
    const review = await this.completed(reviewId);
    const finding = review.findings.find(({ id }) => id === findingId);

    if (!finding || finding.state === "resolved")
      throw new ThreadError("This finding is no longer open.");

    return this.save({
      ...review,
      findings: review.findings.map((item) =>
        item === finding ? { ...item, state: "dismissed", dismissedReason: reason.trim() } : item,
      ),
    });
  }

  async publish({
    reviewId,
    findingIds,
    body,
    comments,
  }: CommandInput<"publish-ai-review">): Promise<AiReview> {
    const review = await this.completed(reviewId);
    const chosen = new Set(findingIds);
    const publishable = review.findings.filter(
      ({ id, state, publishedAt }) =>
        chosen.has(id) && publishedAt === null && state !== "dismissed" && state !== "resolved",
    );

    if (publishable.length !== chosen.size)
      throw new ThreadError("Some of these findings were dismissed, fixed or already published.");

    if (!body.trim() && !comments.length) throw new ThreadError("There is nothing to publish.");
    if (this.publishing.has(reviewId)) throw new ThreadError("This review is being published.");

    this.publishing.add(reviewId);

    const action = {
      type: "review",
      verdict: "comment",
      body,
      headCommit: review.headCommit,
      comments,
    } as const;

    await actOnForgeItem(review.item, action).finally(() => this.publishing.delete(reviewId));

    const publishedAt = new Date().toISOString();
    const latest = await this.stored(reviewId);

    return this.save({
      ...latest,
      findings: latest.findings.map((finding) =>
        chosen.has(finding.id) ? { ...finding, publishedAt } : finding,
      ),
    });
  }

  async recover(): Promise<void> {
    for (const review of await this.database.runningAiReviews())
      if (!this.runs.has(review.id))
        await this.save({
          ...review,
          status: "failed",
          message: messages.interrupted,
          endedAt: new Date().toISOString(),
          activity: null,
          approval: null,
        });

    if (!this.runs.size)
      await rm(join(this.dataDirectory, "reviews"), {
        recursive: true,
        force: true,
        maxRetries: 3,
      });
  }

  async close(): Promise<void> {
    this.closed = true;
    const runs = [...this.runs.values()];

    for (const run of runs) run.controller.abort(new ThreadError(messages.interrupted));

    await Promise.allSettled(runs.map((run) => run.finished));
  }

  private reviewer(
    snapshot: Pick<Awaited<ReturnType<Database["snapshot"]>>, "bots" | "defaultBotId">,
    botId: string | null,
    projectId: string | null,
  ): Bot | null {
    const available = snapshot.bots.filter((bot) => botAvailableIn(bot, projectId));

    if (botId === null) {
      const defaultId = resolveDefaultBotId(snapshot.defaultBotId, available);

      return (
        available.find(({ name }) => name === reviewerName) ??
        available.find(({ id }) => id === defaultId) ??
        null
      );
    }

    const bot = available.find(({ id }) => id === botId);

    if (!bot) throw new ThreadError("This agent isn't available in this project. Choose another.");

    return bot;
  }

  private async finish(run: ReviewRun, subject: ReviewSubject): Promise<void> {
    const { signal } = run.controller;
    const deadline = setTimeout(
      () => run.controller.abort(new ThreadError(messages.timedOut)),
      timeLimit,
    );

    const outcome = await this.review(run, subject).catch((cause: unknown): Outcome => {
      const reason: unknown = signal.aborted ? signal.reason : cause;

      if (!(reason instanceof ThreadError || reason instanceof RepositoryError))
        this.events.reportError(reason);

      return {
        status: run.stopped ? "stopped" : "failed",
        message: reason instanceof Error && reason.message ? reason.message : messages.failed,
        result: null,
        findings: [],
      };
    });

    clearTimeout(deadline);
    run.ended = true;

    await removeReviewCheckout(subject.repository.repositoryPath, subject.directory).catch(
      (cause: unknown) => this.events.reportError(cause),
    );

    run.review = {
      ...run.review,
      ...outcome,
      endedAt: new Date().toISOString(),
      activity: null,
      approval: null,
    };

    await this.save(run.review).finally(() => this.runs.delete(run.id));
  }

  private async review(
    run: ReviewRun,
    { directory, detail, repository, pullRequest }: ReviewSubject,
  ): Promise<Outcome> {
    const { signal } = run.controller;
    const { runsCommands, note } = run.review;
    const checkout = await openReviewCheckout(
      repository.repositoryPath,
      directory,
      detail,
      pullRequest,
      signal,
    );

    const linked = await Promise.all(
      detail.linked
        .filter(({ kind }) => kind === "issue")
        .slice(0, linkedLimit)
        .map((issue) =>
          readForgeItem(issue).then(
            (document) => document.slice(0, linkedDocumentLimit),
            () => `# ${issue.title}\n\n(Couldn't be read.)`,
          ),
        ),
    );

    const agent = await this.accounts.resolve(await this.accountOf(run.bot));
    const model = run.bot?.model ?? agent.defaultModel;
    const previous = await this.previousFindings(run.review);
    const askUser = this.approvals.permission(run, {
      scope: {
        cwd: checkout.path,
        workspaces: [
          {
            repositoryId: repository.id,
            repositoryName: repository.name,
            workspacePath: checkout.path,
          },
        ],
      },
      protectedDirectories: [repository.repositoryPath],
    });

    signal.throwIfAborted();
    this.show(run, { activity: "Reading the change" });

    const { structuredOutput } = await runAgent({
      harnessId: agent.account.harnessId,
      pi: agent.pi,
      environment: agent.environment,
      model,
      effort: run.bot?.effort ?? (model === agent.defaultModel ? agent.defaultEffort : null),
      prompt: reviewPrompt({ detail, linked, checkout, previous, note }),
      instructions: reviewerInstructions(run.bot, runsCommands),
      cwd: checkout.path,
      protectedDirectories: [parse(checkout.path).root],
      untrustedWorkspace: true,
      resume: null,
      signal,
      skills: { type: "none" },
      tools: runsCommands ? [...readingTools, "Bash"] : readingTools,
      schema: reviewSchema,
      checkResult: (value) =>
        Result.match(readReport(value, checkout, runsCommands), {
          onFailure: (reason) => reason,
          onSuccess: () => undefined,
        }),
      onApproval: onlyInside(checkout.directory, checkout.path, askUser),
      onToolActivity: async (activity) => {
        if (activity.status === "running") this.show(run, { activity: describe(activity) });
      },
      onUsage: async (report) => {
        if (report) await this.database.recordGenerationUsage("ai-review", report);
      },
    });

    signal.throwIfAborted();

    const report = Schema.decodeUnknownOption(Schema.Json)(structuredOutput).pipe(
      Option.flatMap((value) => Result.getSuccess(readReport(value, checkout, runsCommands))),
    );

    if (Option.isNone(report))
      throw new ThreadError("The agent ended without a valid review. Start it again.");

    const { verdict, summary } = report.value;

    return {
      status: "completed",
      message: null,
      result: { verdict, summary },
      findings: reconcileFindings(report.value, await this.previousFindings(run.review)),
    };
  }

  private async accountOf(bot: Bot | null): Promise<string> {
    const snapshot = await this.database.snapshot();
    const account =
      bot?.agentAccountId ??
      (bot
        ? snapshot.agentAccounts.find(({ harnessId }) => harnessId === bot.harnessId)
        : cookAssistantAccount(snapshot)
      )?.id;

    if (!account)
      throw new ThreadError("This review needs a model provider. Add one in Settings.", "account");

    return account;
  }

  private async previousFindings(review: AiReview): Promise<ReadonlyArray<AiFinding>> {
    const reviews = await this.database.aiReviews(itemKey(review.item));
    const previous = reviews.find(({ id, status }) => id !== review.id && status === "completed");

    return previous?.findings ?? [];
  }

  private pendingApproval(run: ReviewRun): AiReview["approval"] {
    for (const [id, { ask }] of run.approvals) {
      if (!ask) continue;
      const command = Option.getOrUndefined(decodeInput(ask.input))?.command;

      return {
        id,
        toolName: ask.toolName,
        detail: (command ?? ask.input).slice(0, 4000),
        reason: ask.reason ?? null,
      };
    }

    return null;
  }

  private show(run: ReviewRun, patch: Partial<Pick<AiReview, "activity" | "approval">>): void {
    if (run.ended) return;
    run.review = { ...run.review, ...patch };
    this.events.changed(run.review);
  }

  private async save(review: AiReview): Promise<AiReview> {
    await this.database.saveAiReview(itemKey(review.item), review);
    this.events.changed(review);

    return review;
  }

  private async stored(reviewId: string): Promise<AiReview> {
    const review = await this.database.aiReview(reviewId);

    if (!review) throw new ThreadError("This review no longer exists.");

    return review;
  }

  private async completed(reviewId: string): Promise<AiReview> {
    const review = await this.stored(reviewId);

    if (review.status !== "completed")
      throw new ThreadError("This review has no findings to act on.");

    return review;
  }
}
