import type {
  PullRequest,
  PullRequestCheck,
  PullRequestMergeMethod,
  Repository,
  Mission,
  WorkspacePullRequest,
} from "@chef/domain";
import { pullRequestDescriptionLimit } from "@chef/protocol";
import { Effect, Result, Match, Option, Schema } from "effect";

import { attempt, hasErrorCode, isSystemError, runPromise } from "./errors";
import {
  httpsUrl,
  parseForgeRemote,
  pullRequestForge,
  type ForgeRemote,
  type PullRequestForge,
} from "./forge-remote";
import {
  gitlabActionFailure,
  gitlabBranches,
  gitlabCreate,
  gitlabLookup,
  gitlabMerge,
  gitlabUpdate,
} from "./gitlab-merge-requests";
import { inspectMissionCheckout } from "./missions";
import { RepositoryError } from "./projects";
import { execute, glabSubfolders, readGlabHosts } from "./tools";

type Result = WorkspacePullRequest["result"];

export type Head = ForgeRemote & { forge: PullRequestForge; remote: string; ref: string };

const CheckRun = Schema.Struct({
  __typename: Schema.Literal("CheckRun"),
  name: Schema.String,
  status: Schema.String,
  conclusion: Schema.NullOr(Schema.String),
  detailsUrl: Schema.NullOr(Schema.String),
});

const StatusContext = Schema.Struct({
  __typename: Schema.Literal("StatusContext"),
  context: Schema.String,
  state: Schema.String,
  targetUrl: Schema.NullOr(Schema.String),
});

const Contexts = Schema.Struct({
  pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean, endCursor: Schema.NullOr(Schema.String) }),
  nodes: Schema.Array(Schema.Union([CheckRun, StatusContext])),
});

const LastCommit = Schema.Struct({
  nodes: Schema.Array(
    Schema.Struct({
      commit: Schema.Struct({
        statusCheckRollup: Schema.NullOr(Schema.Struct({ contexts: Contexts })),
      }),
    }),
  ),
});

const PullRequestFields = {
  id: Schema.String,
  number: Schema.Int,
  title: Schema.String,
  body: Schema.String,
  url: Schema.String,
  state: Schema.Literals(["OPEN", "CLOSED", "MERGED"]),
  isDraft: Schema.Boolean,
  baseRepository: Schema.NullOr(
    Schema.Struct({
      nameWithOwner: Schema.String,
      mergeCommitAllowed: Schema.Boolean,
      squashMergeAllowed: Schema.Boolean,
      rebaseMergeAllowed: Schema.Boolean,
    }),
  ),
  baseRefName: Schema.String,
  headRefName: Schema.String,
  headRefOid: Schema.String,
  mergeable: Schema.Literals(["MERGEABLE", "CONFLICTING", "UNKNOWN"]),
  mergeStateStatus: Schema.String,
  additions: Schema.Int,
  deletions: Schema.Int,
  changedFiles: Schema.Int,
};

const PullRequestNode = Schema.Struct({ ...PullRequestFields, commits: LastCommit });

const DefaultBranch = Schema.NullOr(Schema.Struct({ name: Schema.String }));

const HeadPullRequests = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      repository: Schema.Struct({
        nameWithOwner: Schema.String,
        defaultBranchRef: DefaultBranch,
        parent: Schema.NullOr(
          Schema.Struct({ nameWithOwner: Schema.String, defaultBranchRef: DefaultBranch }),
        ),
        ref: Schema.NullOr(
          Schema.Struct({
            open: Schema.Struct({ nodes: Schema.Array(PullRequestNode) }),
            latest: Schema.Struct({ nodes: Schema.Array(PullRequestNode) }),
          }),
        ),
      }),
    }),
  }),
);

const ChecksPage = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({ node: Schema.Struct({ commits: LastCommit }) }),
  }),
);

const GraphQLErrors = Schema.fromJsonString(
  Schema.Struct({
    errors: Schema.Array(
      Schema.Struct({
        type: Schema.optional(Schema.String),
        message: Schema.optional(Schema.String),
      }),
    ),
  }),
);

const CommandOutput = Schema.Struct({
  stdout: Schema.optional(Schema.String),
  stderr: Schema.optional(Schema.String),
});

const contextFields = `nodes {
  __typename
  ... on CheckRun { name status conclusion detailsUrl }
  ... on StatusContext { context state targetUrl }
}
pageInfo { hasNextPage endCursor }`;

const pullRequestFieldList =
  "id number title body url state isDraft baseRepository { nameWithOwner mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed } baseRefName headRefName headRefOid mergeable mergeStateStatus additions deletions changedFiles";

const pullRequestFragment = `fragment pullRequest on PullRequest {
  ${pullRequestFieldList}
  commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { ${contextFields} } } } } }
}`;

const headQuery = `query($owner: String!, $name: String!, $ref: String!) {
  repository(owner: $owner, name: $name) {
    nameWithOwner
    defaultBranchRef { name }
    parent { nameWithOwner defaultBranchRef { name } }
    ref(qualifiedName: $ref) {
      open: associatedPullRequests(states: [OPEN], first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ...pullRequest } }
      latest: associatedPullRequests(first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ...pullRequest } }
    }
  }
}
${pullRequestFragment}`;

const checksQuery = `query($id: ID!, $after: String!) {
  node(id: $id) {
    ... on PullRequest {
      commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100, after: $after) { ${contextFields} } } } } }
    }
  }
}`;

const maxCheckPages = 20;

const failedConclusions: Record<string, true> = {
  FAILURE: true,
  TIMED_OUT: true,
  CANCELLED: true,
  ACTION_REQUIRED: true,
  STARTUP_FAILURE: true,
  STALE: true,
};

function checkFrom(check: typeof CheckRun.Type | typeof StatusContext.Type): PullRequestCheck {
  if (check.__typename === "StatusContext")
    return {
      name: check.context,
      state:
        check.state === "SUCCESS"
          ? "success"
          : check.state === "FAILURE" || check.state === "ERROR"
            ? "failure"
            : "pending",
      url: httpsUrl(check.targetUrl),
    };

  return {
    name: check.name,
    state:
      check.status !== "COMPLETED"
        ? "pending"
        : check.conclusion === "SUCCESS"
          ? "success"
          : failedConclusions[check.conclusion ?? ""]
            ? "failure"
            : "skipped",
    url: httpsUrl(check.detailsUrl),
  };
}

export const unavailable = (
  reason: Extract<Result, { status: "unavailable" }>["reason"],
  message: string,
): Result => ({
  status: "unavailable",
  reason,
  message,
});

const gitSetting = (workspacePath: string, key: string) =>
  attempt(() =>
    execute("git", ["-C", workspacePath, "config", "--get", key], {
      encoding: "utf8",
      timeout: 5000,
    }),
  ).pipe(
    Effect.map(({ stdout }) => stdout.trim()),
    Effect.option,
    Effect.map(Option.filter((value) => value !== "" && value !== ".")),
  );

function branchHead(
  workspacePath: string,
  branch: string,
  repository: Repository | undefined,
): Effect.Effect<Option.Option<Head>> {
  return Effect.gen(function* () {
    const [pushRemote = "", pushRef = ""] = yield* attempt(() =>
      execute(
        "git",
        [
          "-C",
          workspacePath,
          "for-each-ref",
          "--format=%(push:remotename)%00%(push:remoteref)",
          `refs/heads/${branch}`,
        ],
        { encoding: "utf8", timeout: 5000 },
      ),
    ).pipe(
      Effect.map(({ stdout }) => stdout.trim().split("\0")),
      Effect.orElseSucceed(() => []),
    );

    const remote = pushRemote || "origin";
    const mode = Option.getOrElse(yield* gitSetting(workspacePath, "push.default"), () => "simple");
    const upstream = yield* gitSetting(workspacePath, `branch.${branch}.remote`);
    const merge = yield* gitSetting(workspacePath, `branch.${branch}.merge`);
    const ref =
      pushRef ||
      ((mode === "upstream" || mode === "tracking") &&
      Option.contains(upstream, remote) &&
      Option.isSome(merge)
        ? merge.value
        : `refs/heads/${branch}`);

    const url = yield* attempt(() =>
      execute("git", ["-C", workspacePath, "remote", "get-url", remote], {
        encoding: "utf8",
        timeout: 5000,
      }),
    ).pipe(Effect.option);

    const glab = yield* attempt(() => readGlabHosts()).pipe(Effect.orElseSucceed(() => []));
    const glabHosts = glab.map((host) => host.hostname);
    const subfolders = glabSubfolders(glab);

    return Option.flatMap(url, ({ stdout }) => parseForgeRemote(stdout.trim(), subfolders)).pipe(
      Option.flatMap((target) =>
        Option.map(
          Option.fromNullishOr(
            pullRequestForge(target.hostname, repository?.provider ?? null, glabHosts),
          ),
          (forge) => ({ ...target, forge, remote, ref }),
        ),
      ),
    );
  });
}

export const graphql = (hostname: string, fields: ReadonlyArray<string>) =>
  attempt(() =>
    execute("gh", ["api", "graphql", "--hostname", hostname, ...fields.flatMap((f) => ["-f", f])], {
      encoding: "utf8",
      timeout: 20000,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" },
    }),
  ).pipe(Effect.map(({ stdout }) => stdout));

function allChecks(
  hostname: string,
  node: typeof PullRequestNode.Type,
): Effect.Effect<ReadonlyArray<PullRequestCheck>, unknown> {
  return Effect.gen(function* () {
    let contexts = node.commits.nodes[0]?.commit.statusCheckRollup?.contexts;
    const checks = [...(contexts?.nodes ?? [])];

    for (let page = 1; contexts?.pageInfo.hasNextPage && page < maxCheckPages; page += 1) {
      const after = contexts.pageInfo.endCursor ?? "";
      const stdout = yield* graphql(hostname, [
        `query=${checksQuery}`,
        `id=${node.id}`,
        `after=${after}`,
      ]);

      contexts = (yield* Schema.decodeUnknownEffect(ChecksPage)(stdout)).data.node.commits.nodes[0]
        ?.commit.statusCheckRollup?.contexts;

      checks.push(...(contexts?.nodes ?? []));
    }

    if (contexts?.pageInfo.hasNextPage)
      return yield* Effect.fail(
        new RepositoryError(
          "This pull request has too many checks to show completely. Open it on GitHub to review them.",
        ),
      );

    return checks.map(checkFrom);
  });
}

const mergeStates: Partial<Record<string, PullRequest["mergeState"]>> = {
  CLEAN: "clean",
  HAS_HOOKS: "clean",
  BLOCKED: "blocked",
  BEHIND: "behind",
  UNSTABLE: "unstable",
  DIRTY: "dirty",
  DRAFT: "draft",
};

function pullRequestMetadata(
  node: Omit<typeof PullRequestNode.Type, "commits">,
  checks: ReadonlyArray<PullRequestCheck>,
): Effect.Effect<PullRequest, RepositoryError> {
  const url = httpsUrl(node.url);

  if (!url)
    return Effect.fail(
      new RepositoryError("GitHub returned an invalid pull request link. Refresh to try again."),
    );

  return Effect.succeed({
    number: node.number,
    title: node.title,
    body: node.body,
    url,
    state: Match.value(node.state).pipe(
      Match.when("MERGED", () => "merged" as const),
      Match.when("CLOSED", () => "closed" as const),
      Match.orElse(() => (node.isDraft ? ("draft" as const) : ("open" as const))),
    ),
    baseRepository: node.baseRepository?.nameWithOwner ?? null,
    baseBranch: node.baseRefName,
    headBranch: node.headRefName,
    headCommit: node.headRefOid,
    mergeable: Match.value(node.mergeable).pipe(
      Match.when("MERGEABLE", () => "mergeable" as const),
      Match.when("CONFLICTING", () => "conflicting" as const),
      Match.orElse(() => "unknown" as const),
    ),
    mergeState: mergeStates[node.mergeStateStatus] ?? "unknown",
    mergeMethods: node.baseRepository
      ? [
          ...(node.baseRepository.squashMergeAllowed ? (["squash"] as const) : []),
          ...(node.baseRepository.mergeCommitAllowed ? (["merge"] as const) : []),
          ...(node.baseRepository.rebaseMergeAllowed ? (["rebase"] as const) : []),
        ]
      : [],
    additions: node.additions,
    deletions: node.deletions,
    changedFiles: node.changedFiles,
    checks,
  });
}

function commandFailure(cause: unknown) {
  const output = Schema.decodeUnknownOption(CommandOutput)(cause).pipe(
    Option.getOrElse(() => ({ stdout: undefined, stderr: undefined })),
  );

  const errors = Schema.decodeUnknownOption(GraphQLErrors)(output.stdout ?? "").pipe(
    Option.match({ onNone: () => [], onSome: ({ errors }) => errors }),
  );

  return { output, errors };
}

export function failureKind(
  cause: unknown,
): "missing-cli" | "sign-in" | "not-found" | "exists" | "failed" {
  const { output, errors } = commandFailure(cause);

  if (hasErrorCode(cause, "ENOENT")) return "missing-cli";
  if ((isSystemError(cause) && cause.code === 4) || /HTTP 401/.test(output.stderr ?? ""))
    return "sign-in";

  if (errors.some((error) => error.type === "NOT_FOUND")) return "not-found";

  return errors.some((error) => /pull request already exists/i.test(error.message ?? ""))
    ? "exists"
    : "failed";
}

function lookup(head: Head, baseBranch: string | null): Effect.Effect<Result> {
  if (head.forge === "gitlab") return gitlabLookup(head, baseBranch);
  const repository = `${head.owner}/${head.name}`;

  return graphql(head.hostname, [
    `query=${headQuery}`,
    `owner=${head.owner}`,
    `name=${head.name}`,
    `ref=${head.ref}`,
  ]).pipe(
    Effect.flatMap((stdout) => Schema.decodeUnknownEffect(HeadPullRequests)(stdout)),
    Effect.flatMap(({ data }) => {
      const found = data.repository.ref?.open.nodes[0] ?? data.repository.ref?.latest.nodes[0];

      if (found)
        return allChecks(head.hostname, found).pipe(
          Effect.flatMap((checks) => pullRequestMetadata(found, checks)),
          Effect.map((pullRequest): Result => ({ status: "found", pullRequest })),
        );

      const base = data.repository.parent ?? data.repository;
      const branch = baseBranch ?? base.defaultBranchRef?.name;

      return Effect.succeed<Result>({
        status: "none",
        head: {
          repository: data.repository.nameWithOwner,
          branch: head.ref.replace(/^refs\/heads\//, ""),
        },
        base: branch ? { repository: base.nameWithOwner, branch } : null,
      });
    }),
    Effect.catch((cause) =>
      Effect.succeed(
        cause instanceof RepositoryError
          ? unavailable("failed", cause.message)
          : Match.value(failureKind(cause)).pipe(
              Match.when("missing-cli", () =>
                unavailable("missing-cli", "Install GitHub CLI (gh) to see pull requests."),
              ),
              Match.when("sign-in", () =>
                unavailable(
                  "sign-in",
                  `Sign in with gh auth login --hostname ${head.hostname} to see pull requests.`,
                ),
              ),
              Match.when("not-found", () =>
                unavailable(
                  "failed",
                  `GitHub can't find ${repository} with your gh sign-in. Check the remote and your access, then refresh.`,
                ),
              ),
              Match.orElse(() =>
                unavailable(
                  "failed",
                  `Couldn't load pull requests for ${repository}. Check your connection, then refresh.`,
                ),
              ),
            ),
      ),
    ),
  );
}

type ResolvedWorkspace =
  | { kind: "published"; branch: string; changed: boolean; head: Head }
  | { kind: "stopped"; branch: string | null; changed: boolean; result: Result };

const gitOutput = (workspacePath: string, args: ReadonlyArray<string>) =>
  attempt(() =>
    execute("git", ["-C", workspacePath, ...args], { encoding: "utf8", timeout: 5000 }),
  ).pipe(Effect.map(({ stdout }) => stdout.trim()));

function workspaceChanged(workspacePath: string, branch: string | null): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    if ((yield* gitOutput(workspacePath, ["status", "--porcelain=v1"])) !== "") return true;
    if (!branch) return false;

    const start = (yield* gitOutput(workspacePath, [
      "reflog",
      "show",
      "--format=%H",
      `refs/heads/${branch}`,
    ]))
      .split("\n")
      .at(-1);

    if (!start) return true;

    return (yield* gitOutput(workspacePath, ["rev-list", "--count", `${start}..HEAD`])) !== "0";
  }).pipe(Effect.orElseSucceed(() => true));
}

function resolveWorkspace(
  { workspacePath, branch: storedBranch }: Mission["workspaces"][number],
  repository: Repository | undefined,
  signal: AbortSignal,
): Effect.Effect<ResolvedWorkspace> {
  return Effect.gen(function* () {
    const checkout = yield* attempt(() => inspectMissionCheckout(workspacePath, signal)).pipe(
      Effect.result,
    );

    if (Result.isFailure(checkout))
      return {
        kind: "stopped",
        branch: storedBranch,
        changed: true,
        result: unavailable(
          "failed",
          checkout.failure instanceof RepositoryError
            ? checkout.failure.message
            : "This Mission checkout is unavailable. Refresh to try again.",
        ),
      } as const;

    if (checkout.success.workspacePath !== workspacePath)
      return {
        kind: "stopped",
        branch: storedBranch,
        changed: true,
        result: unavailable(
          "failed",
          "This Mission checkout has moved. Restore its original path, then refresh.",
        ),
      } as const;

    const { branch } = checkout.success;
    const changed = yield* workspaceChanged(workspacePath, branch);

    if (!branch)
      return { kind: "stopped", branch, changed, result: { status: "detached" } } as const;

    const head = yield* branchHead(workspacePath, branch, repository);

    return Option.match(head, {
      onNone: () =>
        ({ kind: "stopped", branch, changed, result: { status: "not-github" } }) as const,
      onSome: (value) => ({ kind: "published", branch, changed, head: value }) as const,
    });
  });
}

function repositoryForge(repository: Repository | undefined): PullRequestForge | null {
  return Option.fromNullishOr(repository?.remoteUrl).pipe(
    Option.flatMap(parseForgeRemote),
    Option.flatMap(({ hostname }) =>
      Option.fromNullishOr(pullRequestForge(hostname, repository?.provider ?? null)),
    ),
    Option.getOrNull,
  );
}

export function missionPullRequests(
  mission: Mission,
  repositories: ReadonlyArray<Repository>,
  signal: AbortSignal,
): Promise<ReadonlyArray<WorkspacePullRequest>> {
  return runPromise(
    Effect.forEach(
      mission.workspaces,
      (workspace) => {
        const repository = repositories.find((item) => item.id === workspace.repositoryId);

        return resolveWorkspace(workspace, repository, signal).pipe(
          Effect.flatMap((resolved) =>
            resolved.kind === "published"
              ? lookup(resolved.head, repository?.baseBranch ?? null).pipe(
                  Effect.map((result) => ({
                    repositoryId: workspace.repositoryId,
                    provider: resolved.head.forge,
                    branch: resolved.branch,
                    changed: resolved.changed,
                    result,
                  })),
                )
              : Effect.succeed({
                  repositoryId: workspace.repositoryId,
                  provider: repositoryForge(repository),
                  branch: resolved.branch,
                  changed: resolved.changed,
                  result: resolved.result,
                }),
          ),
        );
      },
      { concurrency: "unbounded" },
    ),
  );
}

const RepositoryTarget = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      repository: Schema.Struct({
        id: Schema.String,
        defaultBranchRef: Schema.NullOr(Schema.Struct({ name: Schema.String })),
        parent: Schema.NullOr(
          Schema.Struct({
            id: Schema.String,
            nameWithOwner: Schema.String,
            defaultBranchRef: Schema.NullOr(Schema.Struct({ name: Schema.String })),
          }),
        ),
      }),
    }),
  }),
);

const CreatedPullRequest = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      createPullRequest: Schema.Struct({ pullRequest: Schema.Struct(PullRequestFields) }),
    }),
  }),
);

const UpdatedPullRequest = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      updatePullRequest: Schema.Struct({ pullRequest: PullRequestNode }),
    }),
  }),
);

const MergedPullRequest = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      mergePullRequest: Schema.Struct({ pullRequest: PullRequestNode }),
    }),
  }),
);

const BaseBranches = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      repository: Schema.Struct({
        defaultBranchRef: DefaultBranch,
        refs: Schema.Struct({ nodes: Schema.Array(Schema.Struct({ name: Schema.String })) }),
      }),
    }),
  }),
);

const repositoryQuery = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    id
    defaultBranchRef { name }
    parent { id nameWithOwner defaultBranchRef { name } }
  }
}`;

const createMutation = `mutation($repositoryId: ID!, $baseRefName: String!, $headRefName: String!, $headRepositoryId: ID, $title: String!, $body: String!) {
  createPullRequest(input: { repositoryId: $repositoryId, baseRefName: $baseRefName, headRefName: $headRefName, headRepositoryId: $headRepositoryId, title: $title, body: $body }) {
    pullRequest { ${pullRequestFieldList} }
  }
}`;

const updateMutation = `mutation($id: ID!, $title: String!, $body: String!, $base: String!) {
  updatePullRequest(input: { pullRequestId: $id, title: $title, body: $body, baseRefName: $base }) {
    pullRequest { ...pullRequest }
  }
}
${pullRequestFragment}`;

const mergeMutation = `mutation($id: ID!, $method: PullRequestMergeMethod!, $expected: GitObjectID!) {
  mergePullRequest(input: { pullRequestId: $id, mergeMethod: $method, expectedHeadOid: $expected }) {
    pullRequest { ...pullRequest }
  }
}
${pullRequestFragment}`;

const branchesQuery = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name }
    refs(refPrefix: "refs/heads/", first: 100, orderBy: { field: TAG_COMMIT_DATE, direction: DESC }) { nodes { name } }
  }
}`;

type Action = "create" | "update" | "merge" | "load";

const mergeLabels: Record<PullRequestMergeMethod, string> = {
  squash: "squash",
  merge: "merge commit",
  rebase: "rebase",
};

const busy = new Set<string>();

function missionWorkspace(mission: Mission, repositoryId: string): Mission["workspaces"][number] {
  const workspace = mission.workspaces.find((item) => item.repositoryId === repositoryId);

  if (!workspace)
    throw new RepositoryError("This Repository isn't part of the Mission.", "repository");

  return workspace;
}

function validTitle(command: { title: string; body: string }): string {
  const title = command.title.trim();

  if (!title || title.length > 256)
    throw new RepositoryError("Enter a pull request title of 256 characters or fewer.", "title");

  if (command.body.length > pullRequestDescriptionLimit)
    throw new RepositoryError(
      `Shorten the description to ${pullRequestDescriptionLimit.toLocaleString("en-US")} characters or fewer.`,
      "body",
    );

  return title;
}

function claim(mission: Mission, repositoryId: string, message: string): string {
  const key = `${mission.id}:${repositoryId}`;

  if (busy.has(key)) throw new RepositoryError(message, "repository");
  busy.add(key);

  return key;
}

function publishedHead(
  workspace: Mission["workspaces"][number],
  repositories: ReadonlyArray<Repository>,
  signal: AbortSignal,
  action: Action,
): Effect.Effect<{ head: Head; branch: string }, RepositoryError> {
  return resolveWorkspace(
    workspace,
    repositories.find((item) => item.id === workspace.repositoryId),
    signal,
  ).pipe(
    Effect.flatMap((resolved) =>
      resolved.kind === "published"
        ? Effect.succeed(resolved)
        : Effect.fail(
            new RepositoryError(
              Match.value(resolved.result).pipe(
                Match.when({ status: "unavailable" }, ({ message }) => message),
                Match.when({ status: "detached" }, () =>
                  action === "create"
                    ? "Check out a branch before creating a pull request."
                    : "Check out the pull request's branch to manage it from Chef.",
                ),
                Match.orElse(
                  () =>
                    `This branch has no GitHub or GitLab remote, so Chef can't ${action} its pull request.`,
                ),
              ),
              "repository",
            ),
          ),
    ),
  );
}

function currentPullRequest(head: Head, number: number) {
  return Effect.gen(function* () {
    const { data } = yield* graphql(head.hostname, [
      `query=${headQuery}`,
      `owner=${head.owner}`,
      `name=${head.name}`,
      `ref=${head.ref}`,
    ]).pipe(Effect.flatMap((stdout) => Schema.decodeUnknownEffect(HeadPullRequests)(stdout)));

    const node = data.repository.ref?.open.nodes[0] ?? data.repository.ref?.latest.nodes[0];

    if (node?.number !== number)
      return yield* Effect.fail(
        new RepositoryError(
          `Pull request #${number} no longer belongs to this branch. Refresh to see its current pull request.`,
          "repository",
        ),
      );

    return node;
  });
}

function actionFailure(
  cause: unknown,
  head: Pick<Head, "hostname" | "forge">,
  action: Action,
): RepositoryError {
  const { hostname } = head;

  if (head.forge === "gitlab") return gitlabActionFailure(cause, hostname, action);
  if (cause instanceof RepositoryError) return cause;
  const message = commandFailure(cause).errors.find((error) => error.message)?.message;

  return new RepositoryError(
    Match.value(failureKind(cause)).pipe(
      Match.when("missing-cli", () => `Install GitHub CLI (gh) to ${action} pull requests.`),
      Match.when(
        "sign-in",
        () => `Sign in with gh auth login --hostname ${hostname} to ${action} pull requests.`,
      ),
      Match.when(
        "exists",
        () => "A pull request already exists for this branch. Refresh to see it.",
      ),
      Match.when(
        "not-found",
        () =>
          "GitHub can't find this repository with your gh sign-in. Check the remote and your access.",
      ),
      Match.orElse(() =>
        Match.value(action).pipe(
          Match.when(
            "create",
            () =>
              "GitHub couldn't create the pull request. Check that the branch has commits to propose, then try again.",
          ),
          Match.when("update", () =>
            message
              ? `GitHub couldn't save the pull request: ${message}`
              : "GitHub couldn't save the pull request. Check that the base branch exists and that you can edit it, then try again.",
          ),
          Match.when("merge", () =>
            message
              ? `GitHub couldn't merge the pull request: ${message}`
              : "GitHub couldn't merge the pull request. Refresh to check its merge status, then try again.",
          ),
          Match.orElse(
            () => "Couldn't load branches from GitHub. Check your connection, then try again.",
          ),
        ),
      ),
    ),
    "repository",
  );
}

export function createPullRequest(
  mission: Mission,
  repositories: ReadonlyArray<Repository>,
  command: { repositoryId: string; title: string; body: string },
  signal: AbortSignal,
): Promise<PullRequest> {
  const workspace = missionWorkspace(mission, command.repositoryId);
  const title = validTitle(command);
  const key = claim(mission, workspace.repositoryId, "This pull request is already being created.");
  let failure: Pick<Head, "hostname" | "forge"> = { hostname: "github.com", forge: "github" };

  return runPromise(
    Effect.gen(function* () {
      const { head, branch } = yield* publishedHead(workspace, repositories, signal, "create");
      failure = head;
      const baseBranch =
        repositories.find((item) => item.id === workspace.repositoryId)?.baseBranch ?? null;

      const push = attempt(() =>
        execute(
          "git",
          ["-C", workspace.workspacePath, "push", head.remote, `refs/heads/${branch}:${head.ref}`],
          {
            encoding: "utf8",
            timeout: 120000,
            signal,
            env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
          },
        ),
      ).pipe(
        Effect.mapError(
          () =>
            new RepositoryError(
              `Couldn't push ${branch} to ${head.owner}/${head.name}. Check your Git access to this remote, then try again.`,
              "repository",
            ),
        ),
      );

      if (head.forge === "gitlab")
        return yield* gitlabCreate(head, { branch, baseBranch, title, body: command.body }, push);

      const target = yield* graphql(head.hostname, [
        `query=${repositoryQuery}`,
        `owner=${head.owner}`,
        `name=${head.name}`,
      ]).pipe(Effect.flatMap((stdout) => Schema.decodeUnknownEffect(RepositoryTarget)(stdout)));

      const { repository } = target.data;
      const base = repository.parent ?? repository;
      const baseRefName = baseBranch ?? base.defaultBranchRef?.name;

      if (!baseRefName)
        return yield* Effect.fail(
          new RepositoryError("The base repository has no default branch to target.", "repository"),
        );

      if (!repository.parent && head.ref === `refs/heads/${baseRefName}`)
        return yield* Effect.fail(
          new RepositoryError(
            `${branch} is published to ${head.owner}/${head.name}'s base branch ${baseRefName}. Create a separate branch for this work, then create its pull request.`,
            "repository",
          ),
        );

      yield* push;

      const created = yield* graphql(head.hostname, [
        `query=${createMutation}`,
        `repositoryId=${base.id}`,
        `baseRefName=${baseRefName}`,
        `headRefName=${head.ref.replace(/^refs\/heads\//, "")}`,
        ...(repository.parent ? [`headRepositoryId=${repository.id}`] : []),
        `title=${title}`,
        `body=${command.body}`,
      ]).pipe(Effect.flatMap((stdout) => Schema.decodeUnknownEffect(CreatedPullRequest)(stdout)));

      return yield* pullRequestMetadata(created.data.createPullRequest.pullRequest, []);
    }).pipe(
      Effect.catch((cause) => Effect.fail(actionFailure(cause, failure, "create"))),
      Effect.ensuring(Effect.sync(() => busy.delete(key))),
    ),
  );
}

export function updatePullRequest(
  mission: Mission,
  repositories: ReadonlyArray<Repository>,
  command: { repositoryId: string; number: number; title: string; body: string; base: string },
  signal: AbortSignal,
): Promise<PullRequest> {
  const workspace = missionWorkspace(mission, command.repositoryId);
  const title = validTitle(command);
  const key = claim(mission, workspace.repositoryId, "This pull request is already being saved.");
  let failure: Pick<Head, "hostname" | "forge"> = { hostname: "github.com", forge: "github" };

  return runPromise(
    Effect.gen(function* () {
      const { head } = yield* publishedHead(workspace, repositories, signal, "update");
      failure = head;

      if (head.forge === "gitlab") return yield* gitlabUpdate(head, { ...command, title });
      const current = yield* currentPullRequest(head, command.number);

      const updated = yield* graphql(head.hostname, [
        `query=${updateMutation}`,
        `id=${current.id}`,
        `title=${title}`,
        `body=${command.body}`,
        `base=${command.base}`,
      ]).pipe(Effect.flatMap((stdout) => Schema.decodeUnknownEffect(UpdatedPullRequest)(stdout)));

      const node = updated.data.updatePullRequest.pullRequest;

      return yield* allChecks(head.hostname, node).pipe(
        Effect.flatMap((checks) => pullRequestMetadata(node, checks)),
      );
    }).pipe(
      Effect.catch((cause) => Effect.fail(actionFailure(cause, failure, "update"))),
      Effect.ensuring(Effect.sync(() => busy.delete(key))),
    ),
  );
}

export function mergePullRequest(
  mission: Mission,
  repositories: ReadonlyArray<Repository>,
  command: {
    repositoryId: string;
    number: number;
    headCommit: string;
    method: PullRequestMergeMethod;
  },
  signal: AbortSignal,
): Promise<PullRequest> {
  const workspace = missionWorkspace(mission, command.repositoryId);
  const key = claim(mission, workspace.repositoryId, "This pull request is already being merged.");
  let failure: Pick<Head, "hostname" | "forge"> = { hostname: "github.com", forge: "github" };

  return runPromise(
    Effect.gen(function* () {
      const { head } = yield* publishedHead(workspace, repositories, signal, "merge");
      failure = head;

      if (head.forge === "gitlab") return yield* gitlabMerge(head, command);
      const current = yield* currentPullRequest(head, command.number);

      if (current.headRefOid !== command.headCommit)
        return yield* Effect.fail(
          new RepositoryError(
            `New commits reached #${command.number} since you loaded it. Refresh and review them, then merge.`,
            "repository",
          ),
        );

      const allowed = {
        squash: current.baseRepository?.squashMergeAllowed,
        merge: current.baseRepository?.mergeCommitAllowed,
        rebase: current.baseRepository?.rebaseMergeAllowed,
      }[command.method];

      if (!allowed)
        return yield* Effect.fail(
          new RepositoryError(
            `${current.baseRepository?.nameWithOwner ?? "The base repository"} doesn't allow ${mergeLabels[command.method]} merges. Choose another merge method.`,
            "repository",
          ),
        );

      const merged = yield* graphql(head.hostname, [
        `query=${mergeMutation}`,
        `id=${current.id}`,
        `method=${command.method.toUpperCase()}`,
        `expected=${command.headCommit}`,
      ]).pipe(Effect.flatMap((stdout) => Schema.decodeUnknownEffect(MergedPullRequest)(stdout)));

      const node = merged.data.mergePullRequest.pullRequest;

      return yield* allChecks(head.hostname, node).pipe(
        Effect.flatMap((checks) => pullRequestMetadata(node, checks)),
      );
    }).pipe(
      Effect.catch((cause) => Effect.fail(actionFailure(cause, failure, "merge"))),
      Effect.ensuring(Effect.sync(() => busy.delete(key))),
    ),
  );
}

export function pullRequestBranches(
  mission: Mission,
  repositories: ReadonlyArray<Repository>,
  command: { repositoryId: string; number: number },
  signal: AbortSignal,
): Promise<ReadonlyArray<string>> {
  const workspace = missionWorkspace(mission, command.repositoryId);
  let failure: Pick<Head, "hostname" | "forge"> = { hostname: "github.com", forge: "github" };

  return runPromise(
    Effect.gen(function* () {
      const { head } = yield* publishedHead(workspace, repositories, signal, "load");
      failure = head;

      if (head.forge === "gitlab") return yield* gitlabBranches(head, command.number);
      const node = yield* currentPullRequest(head, command.number);

      const [owner = "", name = ""] = node.baseRepository?.nameWithOwner.split("/") ?? [];

      if (!owner || !name)
        return yield* Effect.fail(
          new RepositoryError(
            "GitHub didn't report this pull request's base repository. Refresh to try again.",
            "repository",
          ),
        );

      const { repository } = (yield* graphql(head.hostname, [
        `query=${branchesQuery}`,
        `owner=${owner}`,
        `name=${name}`,
      ]).pipe(Effect.flatMap((stdout) => Schema.decodeUnknownEffect(BaseBranches)(stdout)))).data;

      const sameRepository = owner === head.owner && name === head.name;

      return [
        ...new Set([
          node.baseRefName,
          ...(repository.defaultBranchRef ? [repository.defaultBranchRef.name] : []),
          ...repository.refs.nodes.map((ref) => ref.name),
        ]),
      ].filter((branch) => !(sameRepository && branch === node.headRefName));
    }).pipe(Effect.catch((cause) => Effect.fail(actionFailure(cause, failure, "load")))),
  );
}
