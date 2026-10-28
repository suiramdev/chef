import { tmpdir } from "node:os";

import type {
  ForgeItem,
  ForgeItemRelation,
  ForgeItems,
  PullRequest,
  PullRequestCheck,
  WorkspacePullRequest,
} from "@chef/domain";
import { Effect, Match, Option, Schema } from "effect";

import { attempt, hasErrorCode } from "./errors";
import { httpsUrl, type ForgeRemote } from "./forge-remote";
import { execute } from "./tools";

type Result = WorkspacePullRequest["result"];

type Head = ForgeRemote & { ref: string };

type Problem = ForgeItems["problems"][number];

const CommandOutput = Schema.Struct({
  stdout: Schema.optional(Schema.String),
  stderr: Schema.optional(Schema.String),
});

export const glabApi = (hostname: string, endpoint: string) =>
  attempt(() =>
    execute("glab", ["api", "--hostname", hostname, "--method", "GET", endpoint], {
      encoding: "utf8",
      timeout: 20000,
      maxBuffer: 8 * 1024 * 1024,
      cwd: tmpdir(),
      env: { ...process.env, GLAB_CHECK_UPDATE: "false", GLAB_NO_PROMPT: "1", NO_COLOR: "1" },
    }),
  ).pipe(Effect.map(({ stdout }) => stdout));

const glabJson = <A, I>(schema: Schema.Codec<A, I>, hostname: string, endpoint: string) =>
  glabApi(hostname, endpoint).pipe(
    Effect.flatMap((stdout) => Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(stdout)),
  );

export function glabFailureKind(
  cause: unknown,
): "missing-cli" | "sign-in" | "not-found" | "failed" {
  if (hasErrorCode(cause, "ENOENT")) return "missing-cli";
  const output = Schema.decodeUnknownOption(CommandOutput)(cause).pipe(
    Option.getOrElse(() => ({ stdout: undefined, stderr: undefined })),
  );

  const text = `${output.stdout ?? ""}\n${output.stderr ?? ""}`;

  if (/\b401\b|unauthorized|no token found|not authenticated|glab auth login/i.test(text))
    return "sign-in";

  return /\b404\b|not found/i.test(text) ? "not-found" : "failed";
}

const project = (path: string) => `projects/${encodeURIComponent(path)}`;

const ProjectFields = {
  id: Schema.Int,
  path_with_namespace: Schema.String,
  default_branch: Schema.optional(Schema.NullOr(Schema.String)),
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

const MergeRequest = Schema.Struct({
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

const pendingMergeStatuses = new Set(["checking", "unchecked", "preparing", "approvals_syncing"]);

const mergeStates: Partial<Record<string, PullRequest["mergeState"]>> = {
  mergeable: "clean",
  draft_status: "draft",
  conflict: "dirty",
  broken_status: "dirty",
  need_rebase: "behind",
};

function mergeRequestMetadata(
  node: typeof MergeRequest.Type,
  baseRepository: string,
  checks: ReadonlyArray<PullRequestCheck>,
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
    baseRepository,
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
    mergeMethods: [],
    additions: 0,
    deletions: 0,
    changedFiles: Number.parseInt(node.changes_count ?? "", 10) || 0,
    checks,
  }));
}

function pipelineChecks(
  hostname: string,
  node: typeof MergeRequest.Type,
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

const unavailable = (
  reason: Extract<Result, { status: "unavailable" }>["reason"],
  message: string,
): Result => ({ status: "unavailable", reason, message });

export function gitlabLookup(head: Head, baseBranch: string | null): Effect.Effect<Result> {
  const repository = `${head.owner}/${head.name}`;
  const branch = head.ref.replace(/^refs\/heads\//, "");

  return Effect.gen(function* () {
    const source = yield* glabJson(Project, head.hostname, project(repository));
    const target = source.forked_from_project ?? source;
    const requests = yield* glabJson(
      Schema.Array(MergeRequestSummary),
      head.hostname,
      `projects/${target.id}/merge_requests?source_branch=${encodeURIComponent(branch)}&state=all&order_by=created_at&sort=desc&per_page=100`,
    );

    const own = requests.filter((item) => item.source_project_id === source.id);
    const found = own.find((item) => item.state === "opened") ?? own[0];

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

    const checks = yield* pipelineChecks(head.hostname, node);

    return Option.match(mergeRequestMetadata(node, target.path_with_namespace, checks), {
      onNone: () =>
        unavailable(
          "failed",
          "GitLab returned an invalid merge request link. Refresh to try again.",
        ),
      onSome: (pullRequest): Result => ({ status: "found", pullRequest }),
    });
  }).pipe(
    Effect.catch((cause) =>
      Effect.succeed(
        Match.value(glabFailureKind(cause)).pipe(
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

const Label = Schema.Struct({ name: Schema.String, color: Schema.String });

const Item = Schema.Struct({
  iid: Schema.Int,
  title: Schema.String,
  description: Schema.NullOr(Schema.String),
  web_url: Schema.String,
  created_at: Schema.String,
  updated_at: Schema.String,
  author: Schema.NullOr(Schema.Struct({ username: Schema.String })),
  references: Schema.optional(Schema.Struct({ full: Schema.String })),
  labels: Schema.optional(Schema.Array(Label)),
  user_notes_count: Schema.optional(Schema.Int),
  draft: Schema.optional(Schema.Boolean),
  work_in_progress: Schema.optional(Schema.Boolean),
  source_branch: Schema.optional(Schema.String),
});

const CurrentUser = Schema.Struct({ username: Schema.String });

type Search = { kind: ForgeItem["kind"]; relation: ForgeItemRelation; endpoint: string };

const listQuery =
  "state=opened&order_by=updated_at&sort=desc&per_page=100&with_labels_details=true";

const searches = (username: string): ReadonlyArray<Search> => [
  {
    kind: "pull-request",
    relation: "review-requested",
    endpoint: `merge_requests?scope=all&reviewer_username=${encodeURIComponent(username)}&${listQuery}`,
  },
  {
    kind: "pull-request",
    relation: "assigned",
    endpoint: `merge_requests?scope=assigned_to_me&${listQuery}`,
  },
  {
    kind: "pull-request",
    relation: "authored",
    endpoint: `merge_requests?scope=created_by_me&${listQuery}`,
  },
  { kind: "issue", relation: "assigned", endpoint: `issues?scope=assigned_to_me&${listQuery}` },
  { kind: "issue", relation: "authored", endpoint: `issues?scope=created_by_me&${listQuery}` },
];

function itemRepository(item: typeof Item.Type): string | null {
  const reference = item.references && /^(.+)[!#]\d+$/.exec(item.references.full)?.[1];

  if (reference) return reference;
  const url = httpsUrl(item.web_url);

  return url ? (new URL(url).pathname.split("/-/")[0]?.replace(/^\/+/, "") ?? null) : null;
}

function itemFrom(
  hostname: string,
  kind: ForgeItem["kind"],
  item: typeof Item.Type,
  repository: string,
  url: string,
  projectId: string | null,
): Omit<ForgeItem, "relations"> {
  return {
    kind,
    provider: "gitlab",
    hostname,
    repository,
    projectId,
    number: item.iid,
    title: item.title,
    body: item.description ?? "",
    url,
    author: item.author?.username ?? null,
    draft: kind === "pull-request" && (item.draft ?? item.work_in_progress ?? false),
    labels: (item.labels ?? []).map((label) => ({
      name: label.name,
      color: label.color.replace(/^#/, ""),
    })),
    comments: item.user_notes_count ?? 0,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
    branch: kind === "pull-request" ? (item.source_branch ?? null) : null,
    checks: null,
    review: null,
  };
}

export function gitlabForgeItems(
  hostname: string,
  projects: ReadonlyMap<string, string>,
): Effect.Effect<{ items: ReadonlyArray<ForgeItem>; problem?: Problem }> {
  return Effect.gen(function* () {
    const { username } = yield* glabJson(CurrentUser, hostname, "user");
    const results = yield* Effect.forEach(
      searches(username),
      (search) =>
        glabJson(Schema.Array(Item), hostname, search.endpoint).pipe(
          Effect.map((items) => ({ search, items })),
        ),
      { concurrency: "unbounded" },
    );

    const found = new Map<string, ForgeItem>();

    for (const { search, items } of results)
      for (const item of items) {
        const repository = itemRepository(item);
        const url = httpsUrl(item.web_url);
        const key = repository ? `${hostname}/${repository}`.toLowerCase() : "";

        if (!repository || !url || !projects.has(key)) continue;
        const id = `${search.kind}:${key}#${item.iid}`;
        const known = found.get(id);

        found.set(
          id,
          known
            ? { ...known, relations: [...known.relations, search.relation] }
            : {
                ...itemFrom(
                  hostname,
                  search.kind,
                  item,
                  repository,
                  url,
                  projects.get(key) ?? null,
                ),
                relations: [search.relation],
              },
        );
      }

    return { items: [...found.values()] };
  }).pipe(
    Effect.catch((cause) =>
      Effect.succeed({
        items: [],
        problem: Match.value(glabFailureKind(cause)).pipe(
          Match.when("missing-cli", (): Problem => ({
            hostname,
            reason: "missing-cli",
            message: "Install GitLab CLI (glab) to see your merge requests and issues.",
          })),
          Match.when("sign-in", (): Problem => ({
            hostname,
            reason: "sign-in",
            message: `Sign in with glab auth login --hostname ${hostname} to see your merge requests and issues.`,
          })),
          Match.orElse((): Problem => ({
            hostname,
            reason: "failed",
            message: `Couldn't load merge requests and issues from ${hostname}. Check your connection, then refresh.`,
          })),
        ),
      }),
    ),
  );
}
