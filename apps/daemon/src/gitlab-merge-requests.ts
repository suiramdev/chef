import { tmpdir } from "node:os";

import type {
  ForgeItem,
  ForgeItemRelation,
  ForgeItems,
  PullRequest,
  PullRequestCheck,
  PullRequestMergeMethod,
  WorkspacePullRequest,
} from "@chef/domain";
import { Effect, Match, Option, Schema } from "effect";

import { attempt, hasErrorCode } from "./errors";
import { httpsUrl, type ForgeRemote } from "./forge-remote";
import { RepositoryError } from "./projects";
import { execute } from "./tools";

type Result = WorkspacePullRequest["result"];

type Head = ForgeRemote & { ref: string };

type Problem = ForgeItems["problems"][number];

const CommandOutput = Schema.Struct({
  stdout: Schema.optional(Schema.String),
  stderr: Schema.optional(Schema.String),
});

type GlabRequest = {
  method?: "GET" | "POST" | "PUT";
  fields?: Readonly<Record<string, string>>;
  paginate?: boolean;
};

export const glabApi = (
  hostname: string,
  endpoint: string,
  { method = "GET", fields = {}, paginate = false }: GlabRequest = {},
) =>
  attempt(() =>
    execute(
      "glab",
      [
        "api",
        "--hostname",
        hostname,
        "--method",
        method,
        ...(paginate ? ["--paginate", "--output", "ndjson"] : []),
        ...Object.entries(fields).flatMap(([key, value]) => ["--raw-field", `${key}=${value}`]),
        endpoint,
      ],
      {
        encoding: "utf8",
        timeout: method === "GET" ? 20000 : 60000,
        maxBuffer: 32 * 1024 * 1024,
        cwd: tmpdir(),
        env: { ...process.env, GLAB_CHECK_UPDATE: "false", GLAB_NO_PROMPT: "1", NO_COLOR: "1" },
      },
    ),
  ).pipe(Effect.map(({ stdout }) => stdout));

export function parseGlabNdjson(stdout: string): ReadonlyArray<unknown> {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

const glabJson = <A, I>(
  schema: Schema.Codec<A, I>,
  hostname: string,
  endpoint: string,
  request?: GlabRequest,
) =>
  glabApi(hostname, endpoint, request).pipe(
    Effect.flatMap((stdout) =>
      request?.paginate
        ? Schema.decodeUnknownEffect(schema)(parseGlabNdjson(stdout))
        : Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(stdout),
    ),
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

function mergeMethods(target: typeof Project.Type): Array<PullRequestMergeMethod> {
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
    { paginate: true },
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

function projects(head: Head) {
  return Effect.gen(function* () {
    const source = yield* glabJson(Project, head.hostname, project(`${head.owner}/${head.name}`));
    const target = source.forked_from_project
      ? yield* glabJson(Project, head.hostname, `projects/${source.forked_from_project.id}`)
      : source;

    return { source, target };
  });
}

function branchMergeRequest(head: Head) {
  const branch = head.ref.replace(/^refs\/heads\//, "");

  return Effect.gen(function* () {
    const { source, target } = yield* projects(head);
    const requests = yield* glabJson(
      Schema.Array(MergeRequestSummary),
      head.hostname,
      `projects/${target.id}/merge_requests?source_branch=${encodeURIComponent(branch)}&state=all&order_by=created_at&sort=desc&per_page=100`,
      { paginate: true },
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

function pullRequestFrom(
  hostname: string,
  node: typeof MergeRequest.Type,
  target: typeof Project.Type,
) {
  return pipelineChecks(hostname, node).pipe(
    Effect.flatMap((checks) =>
      Option.match(mergeRequestMetadata(node, target, checks), {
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

const mergeLabels: Record<PullRequestMergeMethod, string> = {
  squash: "squash",
  merge: "merge commit",
  rebase: "rebase",
};

function currentMergeRequest(head: Head, number: number) {
  return Effect.gen(function* () {
    const { source, target, found } = yield* branchMergeRequest(head);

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
    const { source, target } = yield* projects(head);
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
      { method: "POST", fields },
    );

    return yield* pullRequestFrom(head.hostname, node, target);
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
      },
    );

    return yield* pullRequestFrom(head.hostname, node, target);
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
      },
    );

    return yield* pullRequestFrom(head.hostname, node, target);
  });
}

export function gitlabBranches(head: Head, number: number) {
  return Effect.gen(function* () {
    const { source, target, node } = yield* currentMergeRequest(head, number);
    const branches = yield* glabJson(
      Schema.Array(Schema.Struct({ name: Schema.String })),
      head.hostname,
      `projects/${target.id}/repository/branches?per_page=100`,
      { paginate: true },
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
        glabJson(Schema.Array(Item), hostname, search.endpoint, { paginate: true }).pipe(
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
