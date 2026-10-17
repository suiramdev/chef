import {
  remoteKey,
  type ForgeHost,
  type ForgeItem,
  type ForgeItems,
  type Project,
} from "@chef/domain";
import { Effect, Match, Option, Schema } from "effect";

import { runPromise } from "./errors";
import { failureKind, graphql, httpsUrl, parseGitHubRemote } from "./pull-requests";

const Author = Schema.NullOr(Schema.Struct({ login: Schema.String }));

const Labels = Schema.Struct({
  nodes: Schema.Array(Schema.Struct({ name: Schema.String, color: Schema.String })),
});

const SharedFields = {
  number: Schema.Int,
  title: Schema.String,
  body: Schema.String,
  url: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  author: Author,
  repository: Schema.Struct({ nameWithOwner: Schema.String }),
  labels: Schema.NullOr(Labels),
  comments: Schema.Struct({ totalCount: Schema.Int }),
};

const PullRequestNode = Schema.Struct({
  __typename: Schema.Literal("PullRequest"),
  ...SharedFields,
  isDraft: Schema.Boolean,
  headRefName: Schema.String,
  reviewDecision: Schema.NullOr(Schema.String),
  commits: Schema.Struct({
    nodes: Schema.Array(
      Schema.Struct({
        commit: Schema.Struct({
          statusCheckRollup: Schema.NullOr(Schema.Struct({ state: Schema.String })),
        }),
      }),
    ),
  }),
});

const IssueNode = Schema.Struct({ __typename: Schema.Literal("Issue"), ...SharedFields });

const Search = Schema.Struct({
  nodes: Schema.Array(Schema.NullOr(Schema.Union(PullRequestNode, IssueNode))),
});

const searches = [
  { alias: "reviewRequested", kind: "pull-request", relation: "review-requested" },
  { alias: "assignedPullRequests", kind: "pull-request", relation: "assigned" },
  { alias: "authoredPullRequests", kind: "pull-request", relation: "authored" },
  { alias: "assignedIssues", kind: "issue", relation: "assigned" },
  { alias: "authoredIssues", kind: "issue", relation: "authored" },
] as const;

const qualifiers: Record<(typeof searches)[number]["relation"], string> = {
  "review-requested": "review-requested:@me",
  assigned: "assignee:@me",
  authored: "author:@me",
};

const SearchResults = Schema.parseJson(
  Schema.Struct({
    data: Schema.Struct({
      reviewRequested: Search,
      assignedPullRequests: Search,
      authoredPullRequests: Search,
      assignedIssues: Search,
      authoredIssues: Search,
    }),
  }),
);

const sharedFieldList =
  "number title body url createdAt updatedAt author { login } repository { nameWithOwner } labels(first: 10) { nodes { name color } } comments { totalCount }";

const searchQuery = `query(${searches.map(({ alias }) => `$${alias}: String!`).join(", ")}) {
${searches
  .map(
    ({ alias }) => `  ${alias}: search(query: $${alias}, type: ISSUE, first: 100) {
    nodes {
      __typename
      ... on PullRequest { ${sharedFieldList} isDraft headRefName reviewDecision commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }
      ... on Issue { ${sharedFieldList} }
    }
  }`,
  )
  .join("\n")}
}`;

const checkStates: Partial<Record<string, NonNullable<ForgeItem["checks"]>>> = {
  SUCCESS: "success",
  FAILURE: "failure",
  ERROR: "failure",
  PENDING: "pending",
  EXPECTED: "pending",
};

const reviewStates: Partial<Record<string, NonNullable<ForgeItem["review"]>>> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes-requested",
  REVIEW_REQUIRED: "review-required",
};

type Node = typeof PullRequestNode.Type | typeof IssueNode.Type;

function itemFrom(
  hostname: string,
  node: Node,
  url: string,
  projectId: string | null,
): Omit<ForgeItem, "relations"> {
  const pullRequest = node.__typename === "PullRequest" ? node : undefined;
  const rollup = pullRequest?.commits.nodes[0]?.commit.statusCheckRollup;

  return {
    kind: pullRequest ? "pull-request" : "issue",
    hostname,
    repository: node.repository.nameWithOwner,
    projectId,
    number: node.number,
    title: node.title,
    body: node.body,
    url,
    author: node.author?.login ?? null,
    draft: pullRequest?.isDraft ?? false,
    labels: node.labels?.nodes ?? [],
    comments: node.comments.totalCount,
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
    branch: pullRequest?.headRefName ?? null,
    checks: rollup ? (checkStates[rollup.state] ?? null) : null,
    review: pullRequest ? (reviewStates[pullRequest.reviewDecision ?? ""] ?? null) : null,
  };
}

type Problem = ForgeItems["problems"][number];

function searchHost(
  hostname: string,
  projects: ReadonlyMap<string, string>,
): Effect.Effect<{ items: ReadonlyArray<ForgeItem>; problem?: Problem }> {
  return graphql(hostname, [
    `query=${searchQuery}`,
    ...searches.map(
      ({ alias, kind, relation }) =>
        `${alias}=is:${kind === "pull-request" ? "pr" : "issue"} is:open archived:false ${qualifiers[relation]} sort:updated-desc`,
    ),
  ]).pipe(
    Effect.flatMap((stdout) => Schema.decodeUnknown(SearchResults)(stdout)),
    Effect.map(({ data }) => {
      const found = new Map<string, ForgeItem>();

      for (const { alias, kind, relation } of searches)
        for (const node of data[alias].nodes) {
          if (!node) continue;
          const repository = `${hostname}/${node.repository.nameWithOwner}`.toLowerCase();
          const url = httpsUrl(node.url);

          if (!projects.has(repository) || !url) continue;
          const key = `${kind}:${repository}#${node.number}`;
          const known = found.get(key);

          found.set(
            key,
            known
              ? { ...known, relations: [...known.relations, relation] }
              : {
                  ...itemFrom(hostname, node, url, projects.get(repository) ?? null),
                  relations: [relation],
                },
          );
        }

      return { items: [...found.values()] };
    }),
    Effect.catchAll((cause) =>
      Effect.succeed({
        items: [],
        problem: Match.value(failureKind(cause)).pipe(
          Match.when("missing-cli", (): Problem => ({
            hostname,
            reason: "missing-cli",
            message: "Install GitHub CLI (gh) to see your pull requests and issues.",
          })),
          Match.when("sign-in", (): Problem => ({
            hostname,
            reason: "sign-in",
            message: `Sign in with gh auth login --hostname ${hostname} to see your pull requests and issues.`,
          })),
          Match.orElse((): Problem => ({
            hostname,
            reason: "failed",
            message: `Couldn't load pull requests and issues from ${hostname}. Check your connection, then refresh.`,
          })),
        ),
      }),
    ),
  );
}

export function forgeItems(
  projects: ReadonlyArray<Project>,
  disabledHosts: ReadonlyArray<ForgeHost>,
): Promise<ForgeItems> {
  const disabled = new Set(
    disabledHosts.flatMap((host) => (host.provider === "github" ? [host.hostname] : [])),
  );

  const owners = new Map<string, string>();
  const hosts = new Set<string>();

  for (const project of projects) {
    if (project.archivedAt !== null) continue;

    for (const repository of project.repositories) {
      const remote = Option.flatMap(Option.fromNullable(repository.remoteUrl), parseGitHubRemote);

      if (Option.isNone(remote)) continue;
      const { hostname } = remote.value;

      if (hostname !== "github.com" && repository.provider !== "github") continue;
      if (disabled.has(hostname)) continue;

      const key = remoteKey(`${hostname}/${remote.value.owner}/${remote.value.name}`);

      hosts.add(hostname);

      if (!owners.has(key)) owners.set(key, project.id);
    }
  }

  return runPromise(
    Effect.forEach([...hosts], (hostname) => searchHost(hostname, owners), {
      concurrency: "unbounded",
    }).pipe(
      Effect.map((results) => {
        const problems = results.flatMap(({ problem }) => (problem ? [problem] : []));

        return {
          repositories: owners.size,
          items: results
            .flatMap(({ items }) => items)
            .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
          problems: problems.some(({ reason }) => reason === "missing-cli")
            ? problems.filter(({ reason }) => reason === "missing-cli").slice(0, 1)
            : problems,
        };
      }),
    ),
  );
}
