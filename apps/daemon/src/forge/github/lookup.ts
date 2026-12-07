import type { PullRequest, PullRequestCheck } from "@chef/domain";
import { Effect, Match, Schema } from "effect";

import { RepositoryError } from "../../projects/repositories";
import { httpsUrl } from "../remote";
import { graphql } from "./graphql";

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

export const PullRequestFields = {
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
  reviewDecision: Schema.NullOr(Schema.String),
  additions: Schema.Int,
  deletions: Schema.Int,
  changedFiles: Schema.Int,
};

export const PullRequestNode = Schema.Struct({ ...PullRequestFields, commits: LastCommit });

export const DefaultBranch = Schema.NullOr(Schema.Struct({ name: Schema.String }));

export const HeadPullRequests = Schema.fromJsonString(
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

const contextFields = `nodes {
  __typename
  ... on CheckRun { name status conclusion detailsUrl }
  ... on StatusContext { context state targetUrl }
}
pageInfo { hasNextPage endCursor }`;

export const pullRequestFieldList =
  "id number title body url state isDraft baseRepository { nameWithOwner mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed } baseRefName headRefName headRefOid mergeable mergeStateStatus reviewDecision additions deletions changedFiles";

export const pullRequestFragment = `fragment pullRequest on PullRequest {
  ${pullRequestFieldList}
  commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { ${contextFields} } } } } }
}`;

export const headQuery = `query($owner: String!, $name: String!, $ref: String!) {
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

export function allChecks(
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

export const reviewStates: Partial<Record<string, NonNullable<PullRequest["review"]>>> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes-requested",
  REVIEW_REQUIRED: "review-required",
};

export function pullRequestMetadata(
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
    review: reviewStates[node.reviewDecision ?? ""] ?? null,
  });
}
