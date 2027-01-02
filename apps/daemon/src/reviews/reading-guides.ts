import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { join, parse } from "node:path";

import type { Database } from "@chef/database";
import type { ForgeItemTarget, GuideQuestion, GuideSection, ReadingGuide } from "@chef/domain";
import { linesOutside, linesPatch, movedLines, patchLines } from "@chef/domain/patch-lines";
import type { Command } from "@chef/protocol";
import { Option, Result, type Schema } from "effect";

import type { AgentAccountManager } from "../agents/accounts";
import type { AgentRequest, AgentResult, ResultReply } from "../agents/request";
import { runAgent } from "../agents/run";
import { RepositoryError } from "../projects/repositories";
import { ThreadError } from "../threads/errors";
import { openReviewCheckout, removeReviewCheckout, type ReviewCheckout } from "./checkout";
import {
  answerInstructions,
  answerPrompt,
  answerSchema,
  guideInstructions,
  guidePrompt,
  guideSchema,
  nextStep,
  readAnswer,
  readStep,
  sectionChanges,
} from "./guide-brief";
import { itemKey, onlyInside, openSubject, readingTools, type ReviewSubject } from "./subject";

const writingLimit = 30 * 60_000;
const answerLimit = 5 * 60_000;

const messages = {
  stopped: "You stopped the guide before it was finished.",
  writingTimedOut: "The guide took longer than 30 minutes, so Chef stopped it.",
  answerTimedOut: "The answer took longer than 5 minutes, so Chef stopped it.",
  interrupted: "Chef stopped while this was being written.",
  shuttingDown: "The local service is shutting down.",
  failed: "The guide couldn't be finished.",
  unanswered: "This question couldn't be answered.",
  busy: "Wait until the guide is done with what it's writing.",
};

interface GuideRun {
  readonly key: string;
  readonly controller: AbortController;
  guide: ReadingGuide;
  stopped: boolean;
  saving: Promise<void>;
  finished: Promise<void>;
}

type WriteCommand = Omit<Extract<Command, { type: "write-reading-guide" }>, "type">;

type AskCommand = Omit<Extract<Command, { type: "ask-reading-guide" }>, "type">;

type Prepared = { readonly subject: ReviewSubject; readonly checkout: ReviewCheckout };

export interface ReadingGuideEvents {
  changed(guide: ReadingGuide): void;
  reportError(cause: unknown): void;
}

const pending = ({ answer, error }: GuideQuestion) => answer === null && error === null;

const unfinished = ({ status, sections }: ReadingGuide) =>
  status === "running" || sections.some(({ questions }) => questions.some(pending));

export function keptSection(
  section: GuideSection,
  files: ReviewCheckout["changes"],
): GuideSection | undefined {
  const { content } = section;

  if (!content) return undefined;
  const changes: Array<(typeof content.changes)[number]> = [];

  for (const change of content.changes) {
    const file = files.find(({ path }) => path === change.path);

    if (!file || (file.patch === null) !== (change.patch === "")) return undefined;
    const { originalPath, status } = file;
    const lines = file.patch === null ? [] : patchLines(file.patch);
    const moved = file.patch === null ? [] : movedLines(lines, patchLines(change.patch));

    if (!moved) return undefined;
    changes.push({ path: file.path, originalPath, status, patch: linesPatch(moved) });
  }

  return { ...section, content: { ...content, changes } };
}

export const unexplainedFiles = (
  sections: ReadonlyArray<GuideSection>,
  files: ReviewCheckout["changes"],
): ReadingGuide["unexplained"] =>
  files.flatMap(({ path, patch }) => {
    const shown = sections.flatMap(
      ({ content }) => content?.changes.filter((change) => change.path === path) ?? [],
    );

    if (patch === null) return shown.length ? [] : [{ path, additions: 0, deletions: 0 }];

    const left = linesOutside(
      patchLines(patch),
      shown.flatMap((change) => patchLines(change.patch)),
    );

    const additions = left.filter(({ kind }) => kind === "added").length;

    return left.length || !shown.length
      ? [{ path, additions, deletions: left.length - additions }]
      : [];
  });

export class ReadingGuides {
  private readonly runs = new Map<string, GuideRun>();
  private closed = false;

  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly events: ReadingGuideEvents,
  ) {}

  async read(item: ForgeItemTarget): Promise<ReadingGuide | null> {
    const key = itemKey(item);

    return this.runs.get(key)?.guide ?? (await this.database.readingGuide(key));
  }

  async write({ item, writer, again }: WriteCommand): Promise<ReadingGuide> {
    const key = itemKey(item);
    const active = this.runs.get(key);

    if (active) return this.busy(active);

    const subject = await openSubject(this.database, item);
    const { headCommit } = subject.pullRequest;
    const earlier = again ? null : await this.database.readingGuide(key);

    if (earlier?.status === "completed" && earlier.headCommit === headCommit) return earlier;
    const started = this.runs.get(key);

    if (started) return this.busy(started);
    if (this.closed) throw new ThreadError(messages.shuttingDown);

    const run = this.begin(key, {
      id: earlier?.id ?? randomUUID(),
      item,
      writer,
      headCommit: earlier?.sections.length ? earlier.headCommit : headCommit,
      status: "running",
      message: null,
      createdAt: earlier?.createdAt ?? new Date().toISOString(),
      writtenAt: earlier?.writtenAt ?? null,
      sections: earlier?.sections ?? [],
      unexplained: earlier?.unexplained ?? [],
    });

    const limits = {
      limit: writingLimit,
      timedOut: messages.writingTimedOut,
      failed: messages.failed,
    };

    run.finished = this.attemptWork(run, limits, () =>
      this.withCheckout(run, subject, (prepared) => this.writeSections(run, prepared)),
    ).then((message) => {
      this.change(
        run,
        message === undefined
          ? { status: "completed", writtenAt: new Date().toISOString() }
          : { status: run.stopped ? "stopped" : "failed", message },
      );

      return this.end(run);
    });

    return run.guide;
  }

  async stop(item: ForgeItemTarget): Promise<ReadingGuide | null> {
    const run = this.runs.get(itemKey(item));

    if (run) {
      run.stopped = true;
      run.controller.abort(new ThreadError(messages.stopped));
      await run.finished;
    }

    return this.read(item);
  }

  async ask({ item, sectionId, question }: AskCommand): Promise<ReadingGuide> {
    const key = itemKey(item);
    const subject = await openSubject(this.database, item);
    const guide = await this.database.readingGuide(key);

    if (this.runs.has(key)) throw new ThreadError(messages.busy);
    if (this.closed) throw new ThreadError(messages.shuttingDown);
    const section = guide?.sections.find(({ id }) => id === sectionId);

    if (!guide || !section?.content) throw new ThreadError("This section no longer exists.");

    const asked = { id: randomUUID(), text: question.trim(), answer: null, error: null };
    const run = this.begin(key, guide);
    const answered = (reply: Partial<GuideQuestion>) =>
      this.change(run, {
        sections: run.guide.sections.map((item) =>
          item.id === sectionId
            ? {
                ...item,
                questions: item.questions.map((question) =>
                  question.id === asked.id ? { ...question, ...reply } : question,
                ),
              }
            : item,
        ),
      });

    this.change(run, {
      sections: guide.sections.map((item) =>
        item === section ? { ...item, questions: [...item.questions, asked] } : item,
      ),
    });

    const atGuide = {
      ...subject,
      pullRequest: { ...subject.pullRequest, headCommit: guide.headCommit },
    };

    const limits = {
      limit: answerLimit,
      timedOut: messages.answerTimedOut,
      failed: messages.unanswered,
    };

    run.finished = this.attemptWork(run, limits, () =>
      this.withCheckout(run, atGuide, async (prepared) => {
        const { structuredOutput } = await this.runWriter(run, prepared, {
          prompt: answerPrompt(
            { detail: subject.detail, checkout: prepared.checkout },
            section,
            asked.text,
          ),
          instructions: answerInstructions,
          schema: answerSchema,
        });

        const reply = readAnswer(structuredOutput);

        if (Option.isNone(reply)) throw new ThreadError(messages.unanswered);
        answered({ answer: reply.value.answer });
      }),
    ).then((error) => {
      if (error !== undefined) answered({ error });

      return this.end(run);
    });

    return run.guide;
  }

  async recover(): Promise<void> {
    for (const guide of await this.database.unfinishedReadingGuides()) {
      const key = itemKey(guide.item);

      if (this.runs.has(key)) continue;

      const recovered: ReadingGuide = {
        ...guide,
        status: guide.status === "running" ? "failed" : guide.status,
        message: guide.status === "running" ? messages.interrupted : guide.message,
        sections: guide.sections.map((section) => ({
          ...section,
          questions: section.questions.map((question) =>
            pending(question) ? { ...question, error: messages.interrupted } : question,
          ),
        })),
      };

      await this.database.saveReadingGuide(key, recovered, false);
      this.events.changed(recovered);
    }

    if (!this.runs.size)
      await rm(join(this.dataDirectory, "guides"), { recursive: true, force: true, maxRetries: 3 });
  }

  async close(): Promise<void> {
    this.closed = true;
    const runs = [...this.runs.values()];

    for (const run of runs) run.controller.abort(new ThreadError(messages.interrupted));

    await Promise.allSettled(runs.map((run) => run.finished));
  }

  private busy({ guide }: GuideRun): ReadingGuide {
    if (guide.status !== "running") throw new ThreadError(messages.busy);

    return guide;
  }

  private begin(key: string, guide: ReadingGuide): GuideRun {
    const run: GuideRun = {
      key,
      controller: new AbortController(),
      guide,
      stopped: false,
      saving: Promise.resolve(),
      finished: Promise.resolve(),
    };

    this.runs.set(key, run);
    this.change(run, {});

    return run;
  }

  private change(run: GuideRun, patch: Partial<ReadingGuide>): void {
    const guide = { ...run.guide, ...patch };

    run.guide = guide;
    run.saving = run.saving
      .then(() => this.database.saveReadingGuide(run.key, guide, unfinished(guide)))
      .catch((cause: unknown) => this.events.reportError(cause));

    this.events.changed(guide);
  }

  private async end(run: GuideRun): Promise<void> {
    await run.saving;
    this.runs.delete(run.key);
  }

  private attemptWork(
    run: GuideRun,
    { limit, timedOut, failed }: { limit: number; timedOut: string; failed: string },
    work: () => Promise<void>,
  ): Promise<string | undefined> {
    const { controller } = run;
    const deadline = setTimeout(() => controller.abort(new ThreadError(timedOut)), limit);

    return work()
      .then(
        () => undefined,
        (cause: unknown) => {
          const reason: unknown = controller.signal.aborted ? controller.signal.reason : cause;

          if (!(reason instanceof ThreadError || reason instanceof RepositoryError))
            this.events.reportError(reason);

          return reason instanceof Error && reason.message ? reason.message : failed;
        },
      )
      .finally(() => clearTimeout(deadline));
  }

  private async withCheckout(
    run: GuideRun,
    subject: ReviewSubject,
    use: (prepared: Prepared) => Promise<void>,
  ): Promise<void> {
    const { signal } = run.controller;
    const { detail, repository, pullRequest } = subject;
    const directory = join(this.dataDirectory, "guides", randomUUID());

    await openReviewCheckout(repository.repositoryPath, directory, detail, pullRequest, signal)
      .then((checkout) => {
        signal.throwIfAborted();

        return use({ subject, checkout });
      })
      .then(() => signal.throwIfAborted())
      .finally(() =>
        removeReviewCheckout(repository.repositoryPath, directory).catch((cause: unknown) =>
          this.events.reportError(cause),
        ),
      );
  }

  private async writeSections(run: GuideRun, prepared: Prepared): Promise<void> {
    const { checkout, subject } = prepared;
    const { headCommit } = subject.pullRequest;
    const outdated = run.guide.headCommit !== headCommit;
    const earlier = outdated
      ? run.guide.sections.flatMap((section) => keptSection(section, checkout.changes) ?? [])
      : [];

    const complete = () =>
      this.change(run, { unexplained: unexplainedFiles(run.guide.sections, checkout.changes) });

    if (
      outdated &&
      earlier.length === run.guide.sections.length &&
      unexplainedFiles(earlier, checkout.changes).every(({ path, additions, deletions }) =>
        run.guide.unexplained.some(
          (known) =>
            known.path === path && known.additions === additions && known.deletions === deletions,
        ),
      )
    ) {
      this.change(run, { headCommit, sections: earlier });

      return complete();
    }

    let outlined = !outdated && run.guide.sections.length > 0;

    if (outlined && !nextStep(run.guide.sections)) return complete();

    const take = (value: Schema.Json): ResultReply | undefined => {
      const refused = (reason: string): ResultReply => ({
        status: "refused",
        text: `Not saved: ${reason}`,
      });

      const step = readStep(value);

      if (Result.isFailure(step)) return refused(step.failure.message);
      const { outline, section } = step.success;

      if (!outlined) {
        if (!outline) return refused("submit the outline first, with section null.");
        const kept = outline.flatMap(({ keep }) => (keep === null ? [] : [keep]));

        if (
          new Set(kept).size !== kept.length ||
          kept.length !== earlier.length ||
          !earlier.every(({ id }) => kept.includes(id))
        )
          return refused(
            earlier.length
              ? `keep must hold each of these ids once: ${earlier.map(({ id }) => id).join(", ")}.`
              : "there are no earlier sections, so keep must be null.",
          );

        outlined = true;
        this.change(run, {
          headCommit,
          sections: outline.map(
            ({ title, keep }): GuideSection =>
              earlier.find(({ id }) => id === keep) ?? {
                id: randomUUID(),
                title: title.trim(),
                content: null,
                questions: [],
              },
          ),
        });
      } else {
        const { sections } = run.guide;
        const index = sections.findIndex(({ content }) => content === null);

        if (!section || section.number !== index + 1)
          return refused(nextStep(sections) ?? "every section is written.");

        const changes = sectionChanges(section.changes, checkout);

        if (Result.isFailure(changes)) return refused(changes.failure);
        const { text, diagram } = section;

        this.change(run, {
          sections: sections.map((item, at) =>
            at === index ? { ...item, content: { text, diagram, changes: changes.success } } : item,
          ),
        });
      }

      const next = nextStep(run.guide.sections);

      return next === undefined ? undefined : { status: "next", text: `Saved. ${next}` };
    };

    await this.runWriter(run, prepared, {
      prompt: guidePrompt(
        { detail: subject.detail, checkout },
        outlined ? run.guide.sections : [],
        earlier,
      ),
      instructions: guideInstructions,
      schema: guideSchema,
      onResult: take,
    });

    complete();
  }

  private async runWriter(
    run: GuideRun,
    { checkout }: Prepared,
    request: Pick<AgentRequest, "prompt" | "instructions" | "schema" | "onResult">,
  ): Promise<AgentResult> {
    const { writer } = run.guide;
    const agent = await this.accounts.resolve(writer.agentAccountId);
    const { signal } = run.controller;

    signal.throwIfAborted();

    return runAgent({
      ...request,
      harnessId: agent.account.harnessId,
      runtime: agent.runtime,
      environment: agent.environment,
      model: writer.model ?? agent.defaultModel,
      effort: writer.effort ?? (writer.model === null ? agent.defaultEffort : null),
      cwd: checkout.path,
      protectedDirectories: [parse(checkout.path).root],
      untrustedWorkspace: true,
      resume: null,
      signal,
      skills: { type: "none" },
      tools: readingTools,
      onApproval: onlyInside(checkout.directory, checkout.path, async () => ({
        decision: "deny",
        message: "The guide only reads the change.",
      })),
      onUsage: async (report) => {
        if (report) await this.database.recordGenerationUsage("reading-guide", report);
      },
    });
  }
}
