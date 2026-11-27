import type { PullRequestMergeMethod } from "@chef/domain";
import { Effect, Match, Option, Schema } from "effect";

import { RepositoryError } from "../../projects/repositories";
import { glabJson, CommandOutput, glabFailureKind } from "./glab";
import {
  type Head,
  branchMergeRequest,
  MergeRequest,
  projects,
  pullRequestFrom,
  pendingMergeStatuses,
  mergeMethods,
} from "./merge-requests";

const mergeLabels: Record<PullRequestMergeMethod, string> = {
  squash: "squash",
  merge: "merge commit",
  rebase: "rebase",
};

function currentMergeRequest(head: Head, number: number) {
  return Effect.gen(function* () {
    const { source, target, found } = yield* branchMergeRequest(head, false);

    if (found?.iid !== number)
      return yield* Effect.fail(
        new RepositoryError(
          `Merge request !${number} no longer belongs to this branch. Refresh to see its current merge request.`,
          "repository",
        ),
      );

    const node = yield* glabJson(
      MergeRequest,
      head.hostname,
      `projects/${target.id}/merge_requests/${number}`,
      { pooled: false },
    );

    return { source, target, node };
  });
}

export function gitlabCreate(
  head: Head,
  command: { branch: string; baseBranch: string | null; title: string; body: string },
  push: Effect.Effect<unknown, RepositoryError>,
) {
  return Effect.gen(function* () {
    const { source, target } = yield* projects(head, false);
    const forked = source.id !== target.id;
    const base = command.baseBranch ?? target.default_branch;

    if (!base)
      return yield* Effect.fail(
        new RepositoryError("The base project has no default branch to target.", "repository"),
      );

    if (!forked && head.ref === `refs/heads/${base}`)
      return yield* Effect.fail(
        new RepositoryError(
          `${command.branch} is published to ${source.path_with_namespace}'s base branch ${base}. Create a separate branch for this work, then create its merge request.`,
          "repository",
        ),
      );

    yield* push;

    const fields: Record<string, string> = {
      source_branch: head.ref.replace(/^refs\/heads\//, ""),
      target_branch: base,
      title: command.title,
      description: command.body,
    };

    if (forked) fields.target_project_id = String(target.id);

    const node = yield* glabJson(
      MergeRequest,
      head.hostname,
      `projects/${source.id}/merge_requests`,
      { method: "POST", fields, pooled: false },
    );

    return yield* pullRequestFrom(head.hostname, node, target, false);
  });
}

export function gitlabUpdate(
  head: Head,
  command: { number: number; title: string; body: string; base: string },
) {
  return Effect.gen(function* () {
    const { target } = yield* currentMergeRequest(head, command.number);
    const node = yield* glabJson(
      MergeRequest,
      head.hostname,
      `projects/${target.id}/merge_requests/${command.number}`,
      {
        method: "PUT",
        fields: { title: command.title, description: command.body, target_branch: command.base },
        pooled: false,
      },
    );

    return yield* pullRequestFrom(head.hostname, node, target, false);
  });
}

const mergeStatusAttempts = 8;
const mergeStatusDelay = "500 millis";

function awaitMergeable(hostname: string, projectId: number, number: number) {
  return Effect.gen(function* () {
    for (let attempt = 0; ; attempt++) {
      const node = yield* glabJson(
        MergeRequest,
        hostname,
        `projects/${projectId}/merge_requests/${number}`,
        { pooled: false },
      );

      const status = node.detailed_merge_status ?? "";

      if (!pendingMergeStatuses.has(status) || attempt + 1 >= mergeStatusAttempts) return node;

      yield* Effect.sleep(mergeStatusDelay);
    }
  });
}

export function gitlabMerge(
  head: Head,
  command: { number: number; headCommit: string; method: PullRequestMergeMethod },
) {
  return Effect.gen(function* () {
    const { target, node: current } = yield* currentMergeRequest(head, command.number);

    if (current.sha !== command.headCommit)
      return yield* Effect.fail(
        new RepositoryError(
          `New commits reached !${command.number} since you loaded it. Refresh and review them, then merge.`,
          "repository",
        ),
      );

    if (!mergeMethods(target).includes(command.method))
      return yield* Effect.fail(
        new RepositoryError(
          `${target.path_with_namespace} doesn't allow ${mergeLabels[command.method]} merges. Choose another merge method.`,
          "repository",
        ),
      );

    yield* awaitMergeable(head.hostname, target.id, command.number);

    const node = yield* glabJson(
      MergeRequest,
      head.hostname,
      `projects/${target.id}/merge_requests/${command.number}/merge`,
      {
        method: "PUT",
        fields: { sha: command.headCommit, squash: String(command.method === "squash") },
        pooled: false,
      },
    );

    return yield* pullRequestFrom(head.hostname, node, target, false);
  });
}

export function gitlabBranches(head: Head, number: number) {
  return Effect.gen(function* () {
    const { source, target, node } = yield* currentMergeRequest(head, number);
    const branches = yield* glabJson(
      Schema.Array(Schema.Struct({ name: Schema.String })),
      head.hostname,
      `projects/${target.id}/repository/branches?per_page=100`,
      { paginate: true, pooled: false },
    );

    return [
      ...new Set([
        node.target_branch,
        ...(target.default_branch ? [target.default_branch] : []),
        ...branches.map((branch) => branch.name),
      ]),
    ].filter((branch) => !(source.id === target.id && branch === node.source_branch));
  });
}

const GlabError = Schema.fromJsonString(
  Schema.Struct({
    message: Schema.optional(
      Schema.Union([
        Schema.String,
        Schema.Array(Schema.String),
        Schema.Record(Schema.String, Schema.Array(Schema.String)),
      ]),
    ),
    error: Schema.optional(Schema.String),
  }),
);

function glabMessage(cause: unknown): string | undefined {
  const { stdout } = Schema.decodeUnknownOption(CommandOutput)(cause).pipe(
    Option.getOrElse(() => ({ stdout: undefined })),
  );

  return Schema.decodeUnknownOption(GlabError)(stdout ?? "").pipe(
    Option.flatMap(({ message, error }) =>
      Option.fromNullishOr(
        Match.value(message).pipe(
          Match.when(Match.string, (text) => text),
          Match.when(Match.undefined, () => error),
          Match.orElse((messages) => Object.values(messages).flat().join(" ")),
        ),
      ),
    ),
    Option.getOrUndefined,
  );
}

export function gitlabActionFailure(
  cause: unknown,
  hostname: string,
  action: "create" | "update" | "merge" | "load",
): RepositoryError {
  if (cause instanceof RepositoryError) return cause;
  const message = glabMessage(cause);
  const kind = glabFailureKind(cause);

  if (/already exists/i.test(message ?? ""))
    return new RepositoryError(
      "A merge request already exists for this branch. Refresh to see it.",
      "repository",
    );

  return new RepositoryError(
    Match.value(kind).pipe(
      Match.when("missing-cli", () => `Install GitLab CLI (glab) to ${action} merge requests.`),
      Match.when(
        "sign-in",
        () => `Sign in with glab auth login --hostname ${hostname} to ${action} merge requests.`,
      ),
      Match.when(
        "not-found",
        () =>
          "GitLab can't find this project with your glab sign-in. Check the remote and your access.",
      ),
      Match.orElse(() =>
        Match.value(action).pipe(
          Match.when("create", () =>
            message
              ? `GitLab couldn't create the merge request: ${message}`
              : "GitLab couldn't create the merge request. Check that the branch has commits to propose, then try again.",
          ),
          Match.when("update", () =>
            message
              ? `GitLab couldn't save the merge request: ${message}`
              : "GitLab couldn't save the merge request. Check that the target branch exists and that you can edit it, then try again.",
          ),
          Match.when("merge", () =>
            message
              ? `GitLab couldn't merge the merge request: ${message}`
              : "GitLab couldn't merge the merge request. Refresh to check its merge status, then try again.",
          ),
          Match.orElse(
            () => "Couldn't load branches from GitLab. Check your connection, then try again.",
          ),
        ),
      ),
    ),
    "repository",
  );
}
