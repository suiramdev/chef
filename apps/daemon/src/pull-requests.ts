import type {
  PullRequest,
  PullRequestCheck,
  Repository,
  Thread,
  WorkspacePullRequest,
} from "@chef/domain";
import { Effect, Either, Match, Option, Schema } from "effect";

import { attempt, hasErrorCode, isSystemError, runPromise } from "./errors";
import { RepositoryError } from "./projects";
import { inspectThreadCheckout } from "./threads";
import { execute } from "./tools";

type Result = WorkspacePullRequest["result"];

/** A GitHub repository named by a checkout remote: the explicit target of every lookup. */
type GitHubRemote = { hostname: string; owner: string; name: string };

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

const PullRequestNodes = Schema.parseJson(
  Schema.Struct({
    data: Schema.Struct({
      repository: Schema.Struct({
        pullRequests: Schema.Struct({
          nodes: Schema.Array(
            Schema.Struct({
              number: Schema.Int,
              title: Schema.String,
              url: Schema.String,
              state: Schema.Literal("OPEN", "CLOSED", "MERGED"),
              isDraft: Schema.Boolean,
              headRepositoryOwner: Schema.NullOr(Schema.Struct({ login: Schema.String })),
              commits: Schema.Struct({
                nodes: Schema.Array(
                  Schema.Struct({
                    commit: Schema.Struct({
                      statusCheckRollup: Schema.NullOr(
                        Schema.Struct({
                          contexts: Schema.Struct({
                            nodes: Schema.Array(Schema.Union(CheckRun, StatusContext)),
                          }),
                        }),
                      ),
                    }),
                  }),
                ),
              }),
            }),
          ),
        }),
      }),
    }),
  }),
);

const GraphQLErrors = Schema.parseJson(
  Schema.Struct({ errors: Schema.Array(Schema.Struct({ type: Schema.optional(Schema.String) })) }),
);

/** What a failed `execFile` carries besides its exit code. */
const CommandOutput = Schema.Struct({
  stdout: Schema.optional(Schema.String),
  stderr: Schema.optional(Schema.String),
});

/**
 * Pull requests whose head is the branch, newest first. Commits are the head's last one, where
 * GitHub reports the checks of the pull request.
 */
const query = `query($owner: String!, $name: String!, $branch: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(headRefName: $branch, states: [OPEN, CLOSED, MERGED], first: 50, orderBy: { field: CREATED_AT, direction: DESC }) {
      nodes {
        number title url state isDraft
        headRepositoryOwner { login }
        commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
          __typename
          ... on CheckRun { name status conclusion detailsUrl }
          ... on StatusContext { context state targetUrl }
        } } } } } }
      }
    }
  }
}`;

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

const unavailable = (reason: "missing-cli" | "sign-in" | "failed", message: string): Result => ({
  status: "unavailable",
  reason,
  message,
});

/** Reads `owner/name` from an https, ssh or scp-like remote; credentials in the URL are ignored. */
function parseGitHubRemote(remote: string): Option.Option<GitHubRemote> {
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

/**
 * The branch's own remote, else `origin`. A remote on another host than github.com counts only when
 * the Repository was cloned from GitHub (an Enterprise host).
 */
function branchRemote(
  workspacePath: string,
  branch: string,
  repository: Repository | undefined,
): Effect.Effect<Option.Option<GitHubRemote>> {
  return attempt(() =>
    execute("git", ["-C", workspacePath, "config", "--get", `branch.${branch}.remote`], {
      encoding: "utf8",
      timeout: 5000,
    }),
  ).pipe(
    Effect.map(({ stdout }) => stdout.trim()),
    Effect.filterOrFail((remote) => remote !== "" && remote !== "."),
    Effect.orElseSucceed(() => "origin"),
    Effect.flatMap((remote) =>
      attempt(() =>
        execute("git", ["-C", workspacePath, "remote", "get-url", remote], {
          encoding: "utf8",
          timeout: 5000,
        }),
      ),
    ),
    Effect.map(({ stdout }) =>
      parseGitHubRemote(stdout.trim()).pipe(
        Option.filter(
          (remote) => remote.hostname === "github.com" || repository?.provider === "github",
        ),
      ),
    ),
    Effect.orElseSucceed(() => Option.none()),
  );
}

/**
 * Asks the installed, already authenticated gh for the branch's pull request in the remote's
 * repository: an open one first, else the newest. Only pull requests whose head lives in that
 * owner's repository match, so a fork's branch of the same name never does. Chef never reads or
 * stores gh credentials, and its raw output never reaches the interface.
 */
function lookup(remote: GitHubRemote, branch: string): Effect.Effect<Result> {
  return attempt(() =>
    execute(
      "gh",
      [
        "api",
        "graphql",
        "--hostname",
        remote.hostname,
        "-f",
        `query=${query}`,
        "-f",
        `owner=${remote.owner}`,
        "-f",
        `name=${remote.name}`,
        "-f",
        `branch=${branch}`,
      ],
      {
        encoding: "utf8",
        timeout: 20000,
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" },
      },
    ),
  ).pipe(
    Effect.flatMap(({ stdout }) => Schema.decodeUnknown(PullRequestNodes)(stdout)),
    Effect.map((response): Result => {
      const candidates = response.data.repository.pullRequests.nodes.filter(
        (node) => node.headRepositoryOwner?.login.toLowerCase() === remote.owner.toLowerCase(),
      );

      const found = candidates.find((node) => node.state === "OPEN") ?? candidates[0];

      if (!found) return { status: "none" };
      const url = httpsUrl(found.url);

      if (!url)
        return unavailable(
          "failed",
          "GitHub returned an invalid pull request link. Refresh to try again.",
        );

      const pullRequest: PullRequest = {
        number: found.number,
        title: found.title,
        url,
        state: Match.value(found.state).pipe(
          Match.when("MERGED", () => "merged" as const),
          Match.when("CLOSED", () => "closed" as const),
          Match.orElse(() => (found.isDraft ? ("draft" as const) : ("open" as const))),
        ),
        checks: (found.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? []).map(
          checkFrom,
        ),
      };

      return { status: "found", pullRequest };
    }),
    Effect.catchAll((cause) => {
      const repository = `${remote.owner}/${remote.name}`;
      const output = Schema.decodeUnknownOption(CommandOutput)(cause).pipe(
        Option.getOrElse(() => ({ stdout: undefined, stderr: undefined })),
      );

      if (hasErrorCode(cause, "ENOENT"))
        return Effect.succeed(
          unavailable("missing-cli", "Install GitHub CLI (gh) to see pull requests."),
        );

      if ((isSystemError(cause) && cause.code === 4) || /HTTP 401/.test(output.stderr ?? ""))
        return Effect.succeed(
          unavailable(
            "sign-in",
            `Sign in with gh auth login --hostname ${remote.hostname} to see pull requests.`,
          ),
        );

      const notFound = Schema.decodeUnknownOption(GraphQLErrors)(output.stdout ?? "").pipe(
        Option.exists(({ errors }) => errors.some((error) => error.type === "NOT_FOUND")),
      );

      return Effect.succeed(
        unavailable(
          "failed",
          notFound
            ? `GitHub can't find ${repository} with your gh sign-in. Check the remote and your access, then refresh.`
            : `Couldn't load pull requests for ${repository}. Check your connection, then refresh.`,
        ),
      );
    }),
  );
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
      ({ repositoryId, workspacePath, branch: storedBranch }) =>
        Effect.gen(function* () {
          const repository = repositories.find((item) => item.id === repositoryId);
          const checkout = yield* attempt(() => inspectThreadCheckout(workspacePath, signal)).pipe(
            Effect.either,
          );

          if (Either.isLeft(checkout))
            return {
              repositoryId,
              branch: storedBranch,
              result: unavailable(
                "failed",
                checkout.left instanceof RepositoryError
                  ? checkout.left.message
                  : "This Thread checkout is unavailable. Refresh to try again.",
              ),
            };

          const { branch } = checkout.right;

          if (!branch) return { repositoryId, branch, result: { status: "detached" } as const };
          const remote = yield* branchRemote(workspacePath, branch, repository);

          return {
            repositoryId,
            branch,
            result: Option.isSome(remote)
              ? yield* lookup(remote.value, branch)
              : ({ status: "not-github" } as const),
          };
        }),
      { concurrency: "unbounded" },
    ),
  );
}
