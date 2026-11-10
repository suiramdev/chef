import type { Repository, Mission, WorkspacePullRequest } from "@chef/domain";
import { Effect, Result, Match, Option, Schema } from "effect";

import { inspectMissionCheckout } from "../missions/worktrees";
import { RepositoryError } from "../projects/repositories";
import { attempt, runPromise } from "../shared/errors";
import { execute } from "./cli-tools";
import { graphql, failureKind } from "./github/graphql";
import { headQuery, HeadPullRequests, allChecks, pullRequestMetadata } from "./github/lookup";
import { glabSubfolders, readGlabHosts } from "./gitlab/hosts";
import { gitlabLookup } from "./gitlab/merge-requests";
import {
  parseForgeRemote,
  pullRequestForge,
  type ForgeRemote,
  type PullRequestForge,
} from "./remote";

type Result = WorkspacePullRequest["result"];

export type Head = ForgeRemote & { forge: PullRequestForge; remote: string; ref: string };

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

export function resolveWorkspace(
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
