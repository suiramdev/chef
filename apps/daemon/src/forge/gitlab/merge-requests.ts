import type {
  PullRequest,
  PullRequestCheck,
  PullRequestMergeMethod,
  WorkspacePullRequest,
} from "@chef/domain";
import { Effect, Match, Option, Schema } from "effect";

import { RepositoryError } from "../../projects/repositories";
import { httpsUrl, type ForgeRemote } from "../remote";
import { glabJson, glabFailureKind } from "./glab";

type Result = WorkspacePullRequest["result"];

export type Head = ForgeRemote & { ref: string };

const project = (path: string) => `projects/${encodeURIComponent(path)}`;

const ProjectFields = {
  id: Schema.Int,
  path_with_namespace: Schema.String,
  default_branch: Schema.optional(Schema.NullOr(Schema.String)),
  merge_method: Schema.optional(Schema.String),
  squash_option: Schema.optional(Schema.String),
};

const Project = Schema.Struct({
  ...ProjectFields,
  forked_from_project: Schema.optional(Schema.NullOr(Schema.Struct(ProjectFields))),
});

const MergeRequestSummary = Schema.Struct({
  iid: Schema.Int,
  state: Schema.String,
  source_project_id: Schema.Int,
});

const Pipeline = Schema.Struct({
  id: Schema.Int,
  project_id: Schema.optional(Schema.Int),
  status: Schema.String,
  web_url: Schema.optional(Schema.NullOr(Schema.String)),
});

export const MergeRequest = Schema.Struct({
  iid: Schema.Int,
  title: Schema.String,
  description: Schema.NullOr(Schema.String),
  web_url: Schema.String,
  state: Schema.String,
  draft: Schema.optional(Schema.Boolean),
  work_in_progress: Schema.optional(Schema.Boolean),
  target_project_id: Schema.Int,
  target_branch: Schema.String,
  source_branch: Schema.String,
  sha: Schema.NullOr(Schema.String),
  has_conflicts: Schema.optional(Schema.Boolean),
  detailed_merge_status: Schema.optional(Schema.String),
  changes_count: Schema.optional(Schema.NullOr(Schema.String)),
  head_pipeline: Schema.optional(Schema.NullOr(Pipeline)),
});

const DiffStats = Schema.Struct({
  data: Schema.Struct({
    project: Schema.NullOr(
      Schema.Struct({
        mergeRequest: Schema.NullOr(
          Schema.Struct({
            diffStatsSummary: Schema.NullOr(
              Schema.Struct({ additions: Schema.Int, deletions: Schema.Int }),
            ),
          }),
        ),
      }),
    ),
  }),
});

type LineStats = { additions: number; deletions: number };

const Job = Schema.Struct({
  name: Schema.String,
  status: Schema.String,
  web_url: Schema.optional(Schema.NullOr(Schema.String)),
  allow_failure: Schema.optional(Schema.Boolean),
});

function checkState(status: string, allowFailure = false): PullRequestCheck["state"] {
  return Match.value(status).pipe(
    Match.withReturnType<PullRequestCheck["state"]>(),
    Match.when("success", () => "success"),
    Match.whenOr("failed", "canceled", () => (allowFailure ? "skipped" : "failure")),
    Match.whenOr("skipped", "manual", () => "skipped"),
    Match.orElse(() => "pending"),
  );
}

export const pendingMergeStatuses = new Set([
  "checking",
  "unchecked",
  "preparing",
  "approvals_syncing",
]);

const mergeStates: Partial<Record<string, PullRequest["mergeState"]>> = {
  mergeable: "clean",
  draft_status: "draft",
  conflict: "dirty",
  broken_status: "dirty",
  need_rebase: "behind",
};

export function mergeMethods(target: typeof Project.Type): Array<PullRequestMergeMethod> {
  if (target.squash_option === "always") return ["squash"];

  return [
    ...(target.squash_option && target.squash_option !== "never" ? (["squash"] as const) : []),
    ...(target.merge_method === "merge" ? (["merge"] as const) : []),
    ...(target.merge_method === "rebase_merge" || target.merge_method === "ff"
      ? (["rebase"] as const)
      : []),
  ];
}

function mergeRequestMetadata(
  node: typeof MergeRequest.Type,
  target: typeof Project.Type,
  checks: ReadonlyArray<PullRequestCheck>,
  { additions, deletions }: LineStats,
): Option.Option<PullRequest> {
  const url = httpsUrl(node.web_url);
  const status = node.detailed_merge_status ?? "";
  const draft = node.draft ?? node.work_in_progress ?? false;

  return Option.map(Option.fromNullishOr(url), (url) => ({
    number: node.iid,
    title: node.title,
    body: node.description ?? "",
    url,
    state: Match.value(node.state).pipe(
      Match.when("merged", () => "merged" as const),
      Match.whenOr("closed", "locked", () => "closed" as const),
      Match.orElse(() => (draft ? ("draft" as const) : ("open" as const))),
    ),
    baseRepository: target.path_with_namespace,
    baseBranch: node.target_branch,
    headBranch: node.source_branch,
    headCommit: node.sha ?? "",
    mergeable: node.has_conflicts
      ? "conflicting"
      : pendingMergeStatuses.has(status) || status === ""
        ? "unknown"
        : "mergeable",
    mergeState: node.has_conflicts
      ? "dirty"
      : (mergeStates[status] ??
        (pendingMergeStatuses.has(status) || !status ? "unknown" : "blocked")),
    mergeMethods: mergeMethods(target),
    additions,
    deletions,
    changedFiles: Number.parseInt(node.changes_count ?? "", 10) || 0,
    checks,
  }));
}

function pipelineChecks(
  hostname: string,
  node: typeof MergeRequest.Type,
  pooled: boolean,
): Effect.Effect<ReadonlyArray<PullRequestCheck>, unknown> {
  const pipeline = node.head_pipeline;

  if (!pipeline) return Effect.succeed([]);
  const fallback: PullRequestCheck = {
    name: "pipeline",
    state: checkState(pipeline.status),
    url: httpsUrl(pipeline.web_url ?? null),
  };

  return glabJson(
    Schema.Array(Job),
    hostname,
    `projects/${pipeline.project_id ?? node.target_project_id}/pipelines/${pipeline.id}/jobs?per_page=100`,
    { paginate: true, pooled },
  ).pipe(
    Effect.map((jobs) =>
      jobs.length === 0
        ? [fallback]
        : jobs.map((job) => ({
            name: job.name,
            state: checkState(job.status, job.allow_failure),
            url: httpsUrl(job.web_url ?? null),
          })),
    ),
    Effect.orElseSucceed(() => [fallback]),
  );
}

const diffStatsQuery = `query($path: ID!, $iid: String!) {
  project(fullPath: $path) { mergeRequest(iid: $iid) { diffStatsSummary { additions deletions } } }
}`;

function lineStats(
  hostname: string,
  target: typeof Project.Type,
  node: typeof MergeRequest.Type,
  pooled: boolean,
): Effect.Effect<LineStats> {
  return glabJson(DiffStats, hostname, "graphql", {
    method: "POST",
    fields: { query: diffStatsQuery, path: target.path_with_namespace, iid: String(node.iid) },
    pooled,
  }).pipe(
    Effect.map(
      ({ data }) => data.project?.mergeRequest?.diffStatsSummary ?? { additions: 0, deletions: 0 },
    ),
    Effect.orElseSucceed(() => ({ additions: 0, deletions: 0 })),
  );
}

const unavailable = (
  reason: Extract<Result, { status: "unavailable" }>["reason"],
  message: string,
): Result => ({ status: "unavailable", reason, message });

export function projects(head: Head, pooled = true) {
  return Effect.gen(function* () {
    const source = yield* glabJson(Project, head.hostname, project(`${head.owner}/${head.name}`), {
      pooled,
    });

    const target = source.forked_from_project
      ? yield* glabJson(Project, head.hostname, `projects/${source.forked_from_project.id}`, {
          pooled,
        })
      : source;

    return { source, target };
  });
}

export function branchMergeRequest(head: Head, pooled = true) {
  const branch = head.ref.replace(/^refs\/heads\//, "");

  return Effect.gen(function* () {
    const { source, target } = yield* projects(head, pooled);
    const requests = yield* glabJson(
      Schema.Array(MergeRequestSummary),
      head.hostname,
      `projects/${target.id}/merge_requests?source_branch=${encodeURIComponent(branch)}&state=all&order_by=created_at&sort=desc&per_page=100`,
      { paginate: true, pooled },
    );

    const own = requests.filter((item) => item.source_project_id === source.id);

    return {
      source,
      target,
      branch,
      found: own.find((item) => item.state === "opened") ?? own[0],
    };
  });
}

export function pullRequestFrom(
  hostname: string,
  node: typeof MergeRequest.Type,
  target: typeof Project.Type,
  pooled = true,
) {
  return Effect.all(
    [pipelineChecks(hostname, node, pooled), lineStats(hostname, target, node, pooled)],
    { concurrency: "unbounded" },
  ).pipe(
    Effect.flatMap(([checks, stats]) =>
      Option.match(mergeRequestMetadata(node, target, checks, stats), {
        onNone: () =>
          Effect.fail(
            new RepositoryError(
              "GitLab returned an invalid merge request link. Refresh to try again.",
              "repository",
            ),
          ),
        onSome: Effect.succeed,
      }),
    ),
  );
}

export function gitlabLookup(head: Head, baseBranch: string | null): Effect.Effect<Result> {
  const repository = `${head.owner}/${head.name}`;

  return Effect.gen(function* () {
    const { source, target, branch, found } = yield* branchMergeRequest(head);

    if (!found) {
      const base = baseBranch ?? target.default_branch;

      return {
        status: "none",
        head: { repository: source.path_with_namespace, branch },
        base: base ? { repository: target.path_with_namespace, branch: base } : null,
      } satisfies Result;
    }

    const node = yield* glabJson(
      MergeRequest,
      head.hostname,
      `projects/${target.id}/merge_requests/${found.iid}`,
    );

    const pullRequest = yield* pullRequestFrom(head.hostname, node, target);

    return { status: "found", pullRequest } satisfies Result;
  }).pipe(
    Effect.catch((cause) =>
      Effect.succeed(
        cause instanceof RepositoryError
          ? unavailable("failed", cause.message)
          : Match.value(glabFailureKind(cause)).pipe(
              Match.when("missing-cli", () =>
                unavailable("missing-cli", "Install GitLab CLI (glab) to see merge requests."),
              ),
              Match.when("sign-in", () =>
                unavailable(
                  "sign-in",
                  `Sign in with glab auth login --hostname ${head.hostname} to see merge requests.`,
                ),
              ),
              Match.when("not-found", () =>
                unavailable(
                  "failed",
                  `GitLab can't find ${repository} with your glab sign-in. Check the remote and your access, then refresh.`,
                ),
              ),
              Match.orElse(() =>
                unavailable(
                  "failed",
                  `Couldn't load merge requests for ${repository}. Check your connection, then refresh.`,
                ),
              ),
            ),
      ),
    ),
  );
}
