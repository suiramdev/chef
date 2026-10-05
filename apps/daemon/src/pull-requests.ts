import type {
  PullRequest,
  PullRequestCheck,
  Repository,
  Thread,
  WorkspacePullRequest,
} from "@chef/domain";
import { pullRequestDescriptionLimit } from "@chef/protocol";
import { Effect, Either, Match, Option, Schema } from "effect";

import { attempt, hasErrorCode, isSystemError, runPromise } from "./errors";
import { RepositoryError } from "./projects";
import { inspectThreadCheckout } from "./threads";
import { execute } from "./tools";

type Result = WorkspacePullRequest["result"];

/**
 * Where the branch is published: a GitHub repository named by a checkout remote and the ref the
 * branch is pushed to there. Pull requests are found from this head, so a pull request into the
 * fork's parent counts and a fork's unrelated branch of the same name never does.
 */
type Head = { hostname: string; owner: string; name: string; remote: string; ref: string };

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
  nodes: Schema.Array(Schema.Union(CheckRun, StatusContext)),
});

/** The head commit's checks; GitHub reports a pull request's checks on its last commit. */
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
  url: Schema.String,
  state: Schema.Literal("OPEN", "CLOSED", "MERGED"),
  isDraft: Schema.Boolean,
};

const PullRequestNode = Schema.Struct({ ...PullRequestFields, commits: LastCommit });

const DefaultBranch = Schema.NullOr(Schema.Struct({ name: Schema.String }));

const HeadPullRequests = Schema.parseJson(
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

const ChecksPage = Schema.parseJson(
  Schema.Struct({
    data: Schema.Struct({ node: Schema.Struct({ commits: LastCommit }) }),
  }),
);

const GraphQLErrors = Schema.parseJson(
  Schema.Struct({
    errors: Schema.Array(
      Schema.Struct({
        type: Schema.optional(Schema.String),
        message: Schema.optional(Schema.String),
      }),
    ),
  }),
);

/** What a failed `execFile` carries besides its exit code. */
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

const pullRequestFragment = `fragment pullRequest on PullRequest {
  id number title url state isDraft
  commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { ${contextFields} } } } } }
}`;

/**
 * Pull requests whose head is this ref, in any repository (a fork's parent included): an open one
 * first, else the newest whatever its state.
 */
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

/** Bounds the pages read for one pull request; beyond it the lookup fails rather than truncate. */
const maxCheckPages = 20;

const failedConclusions: Record<string, true> = {
  FAILURE: true,
  TIMED_OUT: true,
  CANCELLED: true,
  ACTION_REQUIRED: true,
  STARTUP_FAILURE: true,
  STALE: true,
};

/** Only https links leave Chef; anything else stays as plain text. */
const httpsUrl = (url: string | null): string | null =>
  url && URL.canParse(url) && new URL(url).protocol === "https:" ? url : null;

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

const unavailable = (
  reason: Extract<Result, { status: "unavailable" }>["reason"],
  message: string,
): Result => ({
  status: "unavailable",
  reason,
  message,
});

/** Reads `owner/name` from an https, ssh or scp-like remote; credentials in the URL are ignored. */
function parseGitHubRemote(
  remote: string,
): Option.Option<{ hostname: string; owner: string; name: string }> {
  const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/)(.+)$/.exec(remote);
  const location = scp
    ? { hostname: scp[1] ?? "", path: scp[2] ?? "" }
    : URL.canParse(remote) && ["https:", "http:", "ssh:", "git:"].includes(new URL(remote).protocol)
      ? { hostname: new URL(remote).hostname, path: new URL(remote).pathname }
      : undefined;

  const segments = location?.path
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.git$/, "")
    .split("/");

  return location && segments?.length === 2 && segments.every(Boolean)
    ? Option.some({
        hostname: location.hostname.toLowerCase(),
        owner: segments[0] ?? "",
        name: segments[1] ?? "",
      })
    : Option.none();
}

/** One Git setting of the checkout; unset, `.` (the local repository) and failures read as none. */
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

/**
 * Resolves where `git push` sends the branch, as Git does. The remote is Git's own push remote
 * (`branch.<b>.pushRemote`, `remote.pushDefault`, the upstream remote, else `origin`), and the ref is
 * an explicit `remote.<r>.push` refspec when one maps the branch. Otherwise only
 * `push.default=upstream` pushes to the upstream merge ref, and only to the upstream remote; every
 * other mode publishes the branch under its own name, so a branch tracking `main` never resolves to
 * `main`. A host other than github.com counts only when the Repository was cloned from GitHub (an
 * Enterprise host).
 */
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

    return Option.flatMap(url, ({ stdout }) => parseGitHubRemote(stdout.trim())).pipe(
      Option.filter(
        (target) => target.hostname === "github.com" || repository?.provider === "github",
      ),
      Option.map((target) => ({ ...target, remote, ref })),
    );
  });
}

/** Runs one GraphQL query through the installed, already authenticated gh. */
const graphql = (hostname: string, fields: ReadonlyArray<string>) =>
  attempt(() =>
    execute("gh", ["api", "graphql", "--hostname", hostname, ...fields.flatMap((f) => ["-f", f])], {
      encoding: "utf8",
      timeout: 20000,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" },
    }),
  ).pipe(Effect.map(({ stdout }) => stdout));

/** Reads every page of the head commit's checks, so a failure past the first page still shows. */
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

      contexts = (yield* Schema.decodeUnknown(ChecksPage)(stdout)).data.node.commits.nodes[0]
        ?.commit.statusCheckRollup?.contexts;

      checks.push(...(contexts?.nodes ?? []));
    }

    // A partial list could hide a failure and read as all passing: say so instead.
    if (contexts?.pageInfo.hasNextPage)
      return yield* Effect.fail(
        new RepositoryError(
          "This pull request has too many checks to show completely. Open it on GitHub to review them.",
        ),
      );

    return checks.map(checkFrom);
  });
}

/** Maps a pull request's own fields; only an https link is accepted. */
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
    url,
    state: Match.value(node.state).pipe(
      Match.when("MERGED", () => "merged" as const),
      Match.when("CLOSED", () => "closed" as const),
      Match.orElse(() => (node.isDraft ? ("draft" as const) : ("open" as const))),
    ),
    checks,
  });
}

/** Classifies a gh failure from its exit code and GitHub's typed errors, never its raw text. */
function failureKind(
  cause: unknown,
): "missing-cli" | "sign-in" | "not-found" | "exists" | "failed" {
  const output = Schema.decodeUnknownOption(CommandOutput)(cause).pipe(
    Option.getOrElse(() => ({ stdout: undefined, stderr: undefined })),
  );

  const errors = Schema.decodeUnknownOption(GraphQLErrors)(output.stdout ?? "").pipe(
    Option.match({ onNone: () => [], onSome: ({ errors }) => errors }),
  );

  if (hasErrorCode(cause, "ENOENT")) return "missing-cli";
  if ((isSystemError(cause) && cause.code === 4) || /HTTP 401/.test(output.stderr ?? ""))
    return "sign-in";

  if (errors.some((error) => error.type === "NOT_FOUND")) return "not-found";

  return errors.some((error) => /pull request already exists/i.test(error.message ?? ""))
    ? "exists"
    : "failed";
}

/**
 * Asks gh for the pull request of the published head. Chef never reads or stores gh credentials,
 * and gh's raw output never reaches the interface.
 */
function lookup(head: Head): Effect.Effect<Result> {
  const repository = `${head.owner}/${head.name}`;

  return graphql(head.hostname, [
    `query=${headQuery}`,
    `owner=${head.owner}`,
    `name=${head.name}`,
    `ref=${head.ref}`,
  ]).pipe(
    Effect.flatMap((stdout) => Schema.decodeUnknown(HeadPullRequests)(stdout)),
    Effect.flatMap(({ data }) => {
      const found = data.repository.ref?.open.nodes[0] ?? data.repository.ref?.latest.nodes[0];

      if (found)
        return allChecks(head.hostname, found).pipe(
          Effect.flatMap((checks) => pullRequestMetadata(found, checks)),
          Effect.map((pullRequest): Result => ({ status: "found", pullRequest })),
        );

      // A pull request would go to the fork's parent, else to this repository: the same rule
      // `createPullRequest` applies.
      const base = data.repository.parent ?? data.repository;

      return Effect.succeed<Result>({
        status: "none",
        head: {
          repository: data.repository.nameWithOwner,
          branch: head.ref.replace(/^refs\/heads\//, ""),
        },
        base: base.defaultBranchRef
          ? { repository: base.nameWithOwner, branch: base.defaultBranchRef.name }
          : null,
      });
    }),
    Effect.catchAll((cause) =>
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

/** A workspace's live branch and where it is published, or the state that stops a lookup. */
type ResolvedWorkspace =
  | { kind: "published"; branch: string; head: Head }
  | { kind: "stopped"; branch: string | null; result: Result };

/**
 * Reads the workspace's current branch and its published head. A redirected workspace (moved, or a
 * symlink to another checkout) is never read as this Thread's branch, as `refresh-thread` and
 * terminals already refuse.
 */
function resolveWorkspace(
  { workspacePath, branch: storedBranch }: Thread["workspaces"][number],
  repository: Repository | undefined,
  signal: AbortSignal,
): Effect.Effect<ResolvedWorkspace> {
  return Effect.gen(function* () {
    const checkout = yield* attempt(() => inspectThreadCheckout(workspacePath, signal)).pipe(
      Effect.either,
    );

    if (Either.isLeft(checkout))
      return {
        kind: "stopped",
        branch: storedBranch,
        result: unavailable(
          "failed",
          checkout.left instanceof RepositoryError
            ? checkout.left.message
            : "This Thread checkout is unavailable. Refresh to try again.",
        ),
      } as const;

    if (checkout.right.workspacePath !== workspacePath)
      return {
        kind: "stopped",
        branch: storedBranch,
        result: unavailable(
          "failed",
          "This Thread checkout has moved. Restore its original path, then refresh.",
        ),
      } as const;

    const { branch } = checkout.right;

    if (!branch) return { kind: "stopped", branch, result: { status: "detached" } } as const;
    const head = yield* branchHead(workspacePath, branch, repository);

    return Option.match(head, {
      onNone: () => ({ kind: "stopped", branch, result: { status: "not-github" } }) as const,
      onSome: (value) => ({ kind: "published", branch, head: value }) as const,
    });
  });
}

/** Reads each workspace's current branch, then its pull request; one failure never hides the others. */
export function threadPullRequests(
  thread: Thread,
  repositories: ReadonlyArray<Repository>,
  signal: AbortSignal,
): Promise<ReadonlyArray<WorkspacePullRequest>> {
  return runPromise(
    Effect.forEach(
      thread.workspaces,
      (workspace) =>
        resolveWorkspace(
          workspace,
          repositories.find((item) => item.id === workspace.repositoryId),
          signal,
        ).pipe(
          Effect.flatMap((resolved) =>
            resolved.kind === "published"
              ? lookup(resolved.head).pipe(
                  Effect.map((result) => ({
                    repositoryId: workspace.repositoryId,
                    branch: resolved.branch,
                    result,
                  })),
                )
              : Effect.succeed({
                  repositoryId: workspace.repositoryId,
                  branch: resolved.branch,
                  result: resolved.result,
                }),
          ),
        ),
      { concurrency: "unbounded" },
    ),
  );
}

const RepositoryTarget = Schema.parseJson(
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

const CreatedPullRequest = Schema.parseJson(
  Schema.Struct({
    data: Schema.Struct({
      createPullRequest: Schema.Struct({ pullRequest: Schema.Struct(PullRequestFields) }),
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

/**
 * Returns the created pull request's own fields only: its checks load with the next lookup, so a
 * failing checks request can never hide a pull request GitHub has already created.
 */
const createMutation = `mutation($repositoryId: ID!, $baseRefName: String!, $headRefName: String!, $headRepositoryId: ID, $title: String!, $body: String!) {
  createPullRequest(input: { repositoryId: $repositoryId, baseRefName: $baseRefName, headRefName: $headRefName, headRepositoryId: $headRepositoryId, title: $title, body: $body }) {
    pullRequest { id number title url state isDraft }
  }
}`;

/** Workspaces with a creation in flight; a second request never creates a duplicate. */
const creating = new Set<string>();

/**
 * Creates the pull request of a Thread workspace's branch. The base is the head repository's parent
 * when it is a fork, else the head repository itself, on its default branch. gh is asked first, so
 * a missing sign-in fails before anything is pushed; the branch is then pushed to its published
 * head with the user's own Git credentials, without force and without changing Git settings.
 */
export function createPullRequest(
  thread: Thread,
  repositories: ReadonlyArray<Repository>,
  command: { repositoryId: string; title: string; body: string },
  signal: AbortSignal,
): Promise<PullRequest> {
  const workspace = thread.workspaces.find((item) => item.repositoryId === command.repositoryId);

  if (!workspace)
    throw new RepositoryError("This Repository isn't part of the Thread.", "repository");

  const title = command.title.trim();

  if (!title || title.length > 256)
    throw new RepositoryError("Enter a pull request title of 256 characters or fewer.", "title");

  if (command.body.length > pullRequestDescriptionLimit)
    throw new RepositoryError(
      `Shorten the description to ${pullRequestDescriptionLimit.toLocaleString("en-US")} characters or fewer.`,
      "body",
    );

  const key = `${thread.id}:${workspace.repositoryId}`;

  if (creating.has(key))
    throw new RepositoryError("This pull request is already being created.", "repository");

  creating.add(key);
  // Named in the sign-in recovery once the published head is known.
  let hostname = "github.com";

  return runPromise(
    Effect.gen(function* () {
      const resolved = yield* resolveWorkspace(
        workspace,
        repositories.find((item) => item.id === workspace.repositoryId),
        signal,
      );

      if (resolved.kind === "stopped")
        return yield* Effect.fail(
          new RepositoryError(
            Match.value(resolved.result).pipe(
              Match.when({ status: "unavailable" }, ({ message }) => message),
              Match.when(
                { status: "detached" },
                () => "Check out a branch before creating a pull request.",
              ),
              Match.orElse(
                () => "This branch has no GitHub remote, so Chef can't create its pull request.",
              ),
            ),
            "repository",
          ),
        );

      const { head, branch } = resolved;
      hostname = head.hostname;
      const target = yield* graphql(head.hostname, [
        `query=${repositoryQuery}`,
        `owner=${head.owner}`,
        `name=${head.name}`,
      ]).pipe(Effect.flatMap((stdout) => Schema.decodeUnknown(RepositoryTarget)(stdout)));

      const { repository } = target.data;
      const base = repository.parent ?? repository;
      const baseRefName = base.defaultBranchRef?.name;

      if (!baseRefName)
        return yield* Effect.fail(
          new RepositoryError("The base repository has no default branch to target.", "repository"),
        );

      // Publishing the default branch onto itself would update it, then fail as a pull request.
      if (!repository.parent && head.ref === `refs/heads/${baseRefName}`)
        return yield* Effect.fail(
          new RepositoryError(
            `${branch} is published to ${head.owner}/${head.name}'s default branch ${baseRefName}. Create a separate branch for this work, then create its pull request.`,
            "repository",
          ),
        );

      yield* attempt(() =>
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

      const created = yield* graphql(head.hostname, [
        `query=${createMutation}`,
        `repositoryId=${base.id}`,
        `baseRefName=${baseRefName}`,
        `headRefName=${head.ref.replace(/^refs\/heads\//, "")}`,
        ...(repository.parent ? [`headRepositoryId=${repository.id}`] : []),
        `title=${title}`,
        `body=${command.body}`,
      ]).pipe(Effect.flatMap((stdout) => Schema.decodeUnknown(CreatedPullRequest)(stdout)));

      return yield* pullRequestMetadata(created.data.createPullRequest.pullRequest, []);
    }).pipe(
      Effect.catchAll((cause) =>
        Effect.fail(
          cause instanceof RepositoryError
            ? cause
            : new RepositoryError(
                Match.value(failureKind(cause)).pipe(
                  Match.when(
                    "missing-cli",
                    () => "Install GitHub CLI (gh) to create pull requests.",
                  ),
                  Match.when(
                    "sign-in",
                    () =>
                      `Sign in with gh auth login --hostname ${hostname} to create pull requests.`,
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
                  Match.orElse(
                    () =>
                      "GitHub couldn't create the pull request. Check that the branch has commits to propose, then try again.",
                  ),
                ),
                "repository",
              ),
        ),
      ),
      Effect.ensuring(Effect.sync(() => creating.delete(key))),
    ),
  );
}
