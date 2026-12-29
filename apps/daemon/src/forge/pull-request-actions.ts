import type { PullRequest, PullRequestMergeMethod, Repository, Mission } from "@chef/domain";
import { pullRequestDescriptionLimit } from "@chef/protocol";
import { Effect, Match, Schema } from "effect";

import { runOperation } from "../plugins/operations";
import { RepositoryError } from "../projects/repositories";
import { attempt, runPromise } from "../shared/errors";
import { PooledForgeCalls } from "../shared/processes";
import { execute } from "./cli-tools";
import {
  repositoryQuery,
  RepositoryTarget,
  createMutation,
  CreatedPullRequest,
  updateMutation,
  UpdatedPullRequest,
  mergeMutation,
  MergedPullRequest,
  branchesQuery,
  BaseBranches,
} from "./github/actions";
import { graphql, failureKind, commandFailure } from "./github/graphql";
import { headQuery, HeadPullRequests, allChecks, pullRequestMetadata } from "./github/lookup";
import {
  gitlabActionFailure,
  gitlabBranches,
  gitlabCreate,
  gitlabMerge,
  gitlabUpdate,
} from "./gitlab/actions";
import { type Head, resolveWorkspace } from "./pull-requests";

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

type NewPullRequest = { repositoryId: string; title: string; body: string };

export async function createPullRequest(
  mission: Mission,
  repositories: ReadonlyArray<Repository>,
  { repositoryId, title, body }: NewPullRequest,
  signal: AbortSignal,
): Promise<PullRequest> {
  return runOperation(
    "pull-request.open",
    { from: "mission", missionId: mission.id, repositoryId, title, body },
    async (input) =>
      createNow(
        mission,
        repositories,
        { repositoryId, title: input.title, body: input.body },
        signal,
      ),
    ({ number, url }) => ({ number, url }),
  );
}

function createNow(
  mission: Mission,
  repositories: ReadonlyArray<Repository>,
  command: NewPullRequest,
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
      Effect.provideService(PooledForgeCalls, false),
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
      Effect.provideService(PooledForgeCalls, false),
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
      Effect.provideService(PooledForgeCalls, false),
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
    }).pipe(
      Effect.provideService(PooledForgeCalls, false),
      Effect.catch((cause) => Effect.fail(actionFailure(cause, failure, "load"))),
    ),
  );
}
