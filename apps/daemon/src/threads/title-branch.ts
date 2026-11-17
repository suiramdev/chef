import { Effect, Schema } from "effect";

import type { ResolvedAgentAccount } from "../agents/accounts";
import { attempt, runPromise } from "../shared/errors";
import type { LiveRun, RunHost } from "./live-run";

const conventionalCommitTypes = [
  "feat",
  "fix",
  "refactor",
  "perf",
  "docs",
  "test",
  "build",
  "ci",
  "style",
  "chore",
] as const;

type BranchType = (typeof conventionalCommitTypes)[number];

export interface BranchName {
  type: BranchType;
  slug: string;
}

export const Title = Schema.Struct({
  title: Schema.NonEmptyString.check(Schema.isMaxLength(100)),
  type: Schema.optional(Schema.String),
  branch: Schema.String.check(Schema.isMaxLength(100)),
});

export const titleSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "branch"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: 100 },
    type: {
      type: "string",
      enum: conventionalCommitTypes,
      description: "Conventional Commits type of the code change.",
    },
    branch: {
      type: "string",
      maxLength: 100,
      description: "Short kebab-case English slug naming the code change, distinct from the title.",
    },
  },
};

export function branchType(type: string | undefined): BranchType {
  return conventionalCommitTypes.find((item) => item === type?.trim().toLowerCase()) ?? "chore";
}

export function missionBranch(name: BranchName | null, prompt: string): string {
  const type = name?.type ?? "chore";
  const words =
    (name?.slug.trim() || prompt)
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .match(/[a-z0-9]+/g)
      ?.filter((word, index) => index > 0 || word !== type) ?? [];

  let slug = "";

  for (const word of words.slice(0, 6)) {
    const next = slug ? `${slug}-${word}` : word;

    if (next.length > 30) break;
    slug = next;
  }

  return `${type}/${slug || "mission"}`;
}

export function titleAndBranch(
  host: Pick<RunHost, "database" | "generate" | "callbacks" | "emit">,
  run: LiveRun,
  agent: ResolvedAgentAccount,
  cwd: string,
  prompt: string,
  naming: { rename: boolean; nameThread: boolean },
): Promise<BranchName | null> {
  return runPromise(
    attempt(async () => {
      const result = await host.generate({
        kind: "title",
        record: (progress) =>
          host.emit(run, [
            {
              type: "run-usage",
              phase: "metadata",
              sessionId: progress.sessionId,
              report: progress.type === "usage.reported" ? progress.report : null,
            },
          ]),
        agent,
        model: agent.titleModel ?? agent.defaultModel,
        effort: null,
        cwd,
        signal: run.controller.signal,
        schema: titleSchema,
        systemPrompt:
          "You name software threads. Reply with a title, a change type and a branch name. title: a concise title of at most six words describing the user's request, in the user's language. type: the Conventional Commits type of the change (feat for new behavior, fix for a bug, refactor for restructuring without behavior change, perf, docs, test, build, ci, style, or chore for maintenance). branch: a short Git branch slug of two to four lowercase English words in kebab-case naming the code change itself, at most 30 characters, without prefix. The branch is not the title rewritten: pick the few words a developer would use for the change (for example, title \"Utiliser le modèle des titres pour les branches\" gives branch ai-branch-names).",
        toolDenial: { message: "Title generation cannot use tools." },
        prompt: `Name this thread from the user's first message. Return only the structured result.\nCHEF_TITLE_REQUEST\n${JSON.stringify({ prompt: prompt.slice(0, 4000) })}`,
      });

      const { title, type, branch } = Schema.decodeUnknownSync(Title)(result.structuredOutput);
      const name = title.trim();

      const missionNamed =
        naming.rename && name && (await host.database.nameMission(run.mission.id, name));

      if (missionNamed) run.mission = { ...run.mission, name };
      const threadNamed =
        naming.nameThread && name && (await host.database.nameThread(run.threadId, name));

      if (missionNamed || threadNamed) await host.callbacks.snapshotChanged();

      return { type: branchType(type), slug: branch };
    }).pipe(
      Effect.catch((cause) =>
        Effect.sync(() => {
          if (!run.controller.signal.aborted) host.callbacks.reportError(cause);

          return null;
        }),
      ),
    ),
  );
}
