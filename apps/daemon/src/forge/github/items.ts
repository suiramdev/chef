import type {
  ForgeItemKind,
  ForgeItemRelation,
  ForgeItemScope,
  ForgeItemState,
} from "@chef/domain";
import { Effect, Match, Result, Schema } from "effect";

import type { ItemList, ListedItem } from "../adapter";
import { httpsUrl } from "../remote";
import { commandFailure, failureKind, graphql } from "./graphql";
import { reviewStates } from "./lookup";

export const Author = Schema.NullOr(Schema.Struct({ login: Schema.String }));

export const Labels = Schema.NullOr(
  Schema.Struct({
    nodes: Schema.Array(Schema.Struct({ name: Schema.String, color: Schema.String })),
  }),
);

const SharedFields = {
  number: Schema.Int,
  title: Schema.String,
  body: Schema.String,
  url: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  author: Author,
  repository: Schema.Struct({ nameWithOwner: Schema.String }),
  labels: Labels,
  comments: Schema.Struct({ totalCount: Schema.Int }),
};

const PullRequestNode = Schema.Struct({
  __typename: Schema.Literal("PullRequest"),
  ...SharedFields,
  state: Schema.Literals(["OPEN", "CLOSED", "MERGED"]),
  mergeable: Schema.String,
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

const IssueNode = Schema.Struct({
  __typename: Schema.Literal("Issue"),
  ...SharedFields,
  state: Schema.Literals(["OPEN", "CLOSED"]),
});

const ItemNode = Schema.Union([PullRequestNode, IssueNode]);

type ItemNode = typeof ItemNode.Type;

const SearchResults = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      search: Schema.Struct({
        pageInfo: Schema.Struct({
          hasNextPage: Schema.Boolean,
          endCursor: Schema.NullOr(Schema.String),
        }),
        nodes: Schema.Array(Schema.NullOr(ItemNode)),
      }),
    }),
  }),
);

const NumberedItems = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Record(
      Schema.String,
      Schema.NullOr(Schema.Struct({ issueOrPullRequest: Schema.NullOr(ItemNode) })),
    ),
  }),
);

const sharedFieldList =
  "number title body url state createdAt updatedAt author { login } repository { nameWithOwner } labels(first: 10) { nodes { name color } } comments { totalCount }";

const itemFields = `__typename
      ... on PullRequest { ${sharedFieldList} mergeable isDraft headRefName reviewDecision commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }
      ... on Issue { ${sharedFieldList} }`;

export const itemStates: Record<"OPEN" | "CLOSED" | "MERGED", ForgeItemState> = {
  OPEN: "open",
  CLOSED: "closed",
  MERGED: "merged",
};

const checkStates: Partial<Record<string, NonNullable<ListedItem["checks"]>>> = {
  SUCCESS: "success",
  FAILURE: "failure",
  ERROR: "failure",
  PENDING: "pending",
  EXPECTED: "pending",
};

const searchQuery = (size: number) => `query($search: String!, $after: String) {
  search(query: $search, type: ISSUE, first: ${size}, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ${itemFields}
    }
  }
}`;

const pageSize = 50;
const listPages = { open: 2, closed: 1 };
const searchLimit = 20;
const qualifierLimit = 256;

interface FoundItem {
  readonly node: ItemNode;
  readonly relation: ForgeItemRelation | null;
}

interface Search {
  readonly query: string;
  readonly relation: ForgeItemRelation | null;
}

const involvingSearches = [
  { kind: "pr", relation: "review-requested", qualifier: "review-requested:@me" },
  { kind: "pr", relation: "assigned", qualifier: "assignee:@me" },
  { kind: "pr", relation: "authored", qualifier: "author:@me" },
  { kind: "issue", relation: "assigned", qualifier: "assignee:@me" },
  { kind: "issue", relation: "authored", qualifier: "author:@me" },
] as const;

function repositoriesOn(hostname: string, projects: ReadonlyMap<string, string>): string[] {
  const prefix = `${hostname}/`.toLowerCase();

  return [...projects.keys()]
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length))
    .filter((repository) => repository.split("/").length === 2);
}

function repositoryQualifiers(repositories: ReadonlyArray<string>, reserved: number): string[] {
  const groups: string[] = [];

  for (const repository of repositories) {
    const qualifier = `repo:${repository}`;
    const last = groups.at(-1);

    if (last !== undefined && reserved + last.length + qualifier.length + 2 < qualifierLimit)
      groups[groups.length - 1] = `${last} ${qualifier}`;
    else groups.push(qualifier);
  }

  return groups;
}

function runSearch(
  hostname: string,
  search: Search,
  { size, pages }: { readonly size: number; readonly pages: number },
): Effect.Effect<ReadonlyArray<FoundItem>, unknown> {
  return Effect.gen(function* () {
    const found: FoundItem[] = [];
    let after: string | null = null;

    for (let page = 0; page < pages; page += 1) {
      const stdout: string = yield* graphql(hostname, [
        `query=${searchQuery(size)}`,
        `search=${search.query}`,
        ...(after === null ? [] : [`after=${after}`]),
      ]);

      const { data } = yield* Schema.decodeUnknownEffect(SearchResults)(stdout);

      for (const node of data.search.nodes)
        if (node) found.push({ node, relation: search.relation });

      if (!data.search.pageInfo.hasNextPage) break;
      after = data.search.pageInfo.endCursor;
    }

    return found;
  });
}

function numberedItems(
  hostname: string,
  repositories: ReadonlyArray<string>,
  number: number,
): Effect.Effect<ReadonlyArray<FoundItem>, unknown> {
  const parameters = repositories.map(
    (_, index) => `$owner${index}: String!, $name${index}: String!`,
  );

  const query = `query(${parameters.join(", ")}) {
${repositories
  .map(
    (_, index) => `  repository${index}: repository(owner: $owner${index}, name: $name${index}) {
    issueOrPullRequest(number: ${number}) {
      ${itemFields}
    }
  }`,
  )
  .join("\n")}
}`;

  return graphql(hostname, [
    `query=${query}`,
    ...repositories.flatMap((repository, index) => {
      const [owner = "", name = ""] = repository.split("/");

      return [`owner${index}=${owner}`, `name${index}=${name}`];
    }),
  ]).pipe(
    Effect.catch((cause) => {
      const { output, errors } = commandFailure(cause);

      return output.stdout && errors.length && errors.every(({ type }) => type === "NOT_FOUND")
        ? Effect.succeed(output.stdout)
        : Effect.fail(cause);
    }),
    Effect.flatMap((stdout) => Schema.decodeUnknownEffect(NumberedItems)(stdout)),
    Effect.map(({ data }) =>
      Object.values(data).flatMap((repository) =>
        repository?.issueOrPullRequest
          ? [{ node: repository.issueOrPullRequest, relation: null }]
          : [],
      ),
    ),
  );
}

function listedItem(
  hostname: string,
  node: ItemNode,
  url: string,
  projectId: string | null,
): Omit<ListedItem, "relations"> {
  const pullRequest = node.__typename === "PullRequest" ? node : undefined;
  const rollup = pullRequest?.commits.nodes[0]?.commit.statusCheckRollup;

  return {
    kind: pullRequest ? "pull-request" : "issue",
    provider: "github",
    hostname,
    repository: node.repository.nameWithOwner,
    projectId,
    number: node.number,
    state: itemStates[node.state],
    conflicting: pullRequest?.mergeable === "CONFLICTING",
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

function listedItems(
  hostname: string,
  projects: ReadonlyMap<string, string>,
  results: ReadonlyArray<FoundItem>,
): ListedItem[] {
  const found = new Map<string, ListedItem>();

  for (const { node, relation } of results) {
    const repository = `${hostname}/${node.repository.nameWithOwner}`.toLowerCase();
    const url = httpsUrl(node.url);

    if (!projects.has(repository) || !url) continue;
    const key = `${repository}#${node.number}`;
    const known = found.get(key);
    const relations = known?.relations ?? [];

    found.set(key, {
      ...(known ?? listedItem(hostname, node, url, projects.get(repository) ?? null)),
      relations: relation && !relations.includes(relation) ? [...relations, relation] : relations,
    });
  }

  return [...found.values()];
}

function listProblem(cause: unknown, hostname: string): NonNullable<ItemList["problem"]> {
  return Match.value(failureKind(cause)).pipe(
    Match.when("missing-cli", () => ({
      hostname,
      reason: "missing-cli" as const,
      message: "Install GitHub CLI (gh) to see your pull requests and issues.",
    })),
    Match.when("sign-in", () => ({
      hostname,
      reason: "sign-in" as const,
      message: `Sign in with gh auth login --hostname ${hostname} to see your pull requests and issues.`,
    })),
    Match.orElse(() => ({
      hostname,
      reason: "failed" as const,
      message: `Couldn't load pull requests and issues from ${hostname}. Check your connection, then refresh.`,
    })),
  );
}

function collect(
  hostname: string,
  projects: ReadonlyMap<string, string>,
  requests: ReadonlyArray<Effect.Effect<ReadonlyArray<FoundItem>, unknown>>,
): Effect.Effect<ItemList> {
  return Effect.forEach(requests, Effect.result, { concurrency: "unbounded" }).pipe(
    Effect.map((results) => {
      const failed = results.find(Result.isFailure);
      const items = listedItems(
        hostname,
        projects,
        results.flatMap((result) => (Result.isSuccess(result) ? result.success : [])),
      );

      return failed ? { items, problem: listProblem(failed.failure, hostname) } : { items };
    }),
  );
}

const byUpdate = (left: ListedItem, right: ListedItem) =>
  right.updatedAt.localeCompare(left.updatedAt);

const openFirst = (left: ListedItem, right: ListedItem) =>
  Number(right.state === "open") - Number(left.state === "open");

export function githubItems(
  hostname: string,
  projects: ReadonlyMap<string, string>,
  scope: ForgeItemScope,
): Effect.Effect<ItemList> {
  const suffix = `is:${scope.state} archived:false`;

  const involving = involvingSearches.map(({ kind, relation, qualifier }) => ({
    query: `is:${kind} ${suffix} ${qualifier} sort:updated-desc`,
    relation,
  }));

  const everything = scope.involving
    ? []
    : repositoryQualifiers(
        repositoriesOn(hostname, projects),
        `is:issue ${suffix} sort:updated-desc`.length,
      ).flatMap((repositories) =>
        (["pr", "issue"] as const).map((kind) => ({
          query: `is:${kind} ${suffix} ${repositories} sort:updated-desc`,
          relation: null,
        })),
      );

  return collect(
    hostname,
    projects,
    [...involving, ...everything].map((search) =>
      runSearch(hostname, search, { size: pageSize, pages: listPages[scope.state] }),
    ),
  ).pipe(Effect.map((list) => ({ ...list, items: list.items.toSorted(byUpdate) })));
}

export function searchGithubItems(
  hostname: string,
  projects: ReadonlyMap<string, string>,
  query: string,
  kind?: ForgeItemKind,
): Effect.Effect<ItemList> {
  const text = query.trim();
  const repositories = repositoriesOn(hostname, projects);
  const number = /^[#!]?(\d{1,9})$/.exec(text)?.[1];
  const link =
    /^(?:https?:\/\/)?([^/\s]+)\/([^/\s]+\/[^/\s]+)\/(?:pull|issues)\/(\d{1,9})(?:[/?#]\S*)?$/i.exec(
      text,
    );

  const numbered = (within: ReadonlyArray<string>, value: string) =>
    within.length
      ? collect(hostname, projects, [numberedItems(hostname, within, Number(value))]).pipe(
          Effect.map((list) => ({
            ...list,
            items: list.items.filter((item) => kind === undefined || item.kind === kind),
          })),
        )
      : Effect.succeed<ItemList>({ items: [] });

  if (link) {
    const [, host = "", repository = "", value = ""] = link;

    return numbered(
      host.toLowerCase() === hostname.toLowerCase()
        ? repositories.filter((known) => known === repository.toLowerCase())
        : [],
      value,
    );
  }

  if (/^https?:\/\//i.test(text)) return Effect.succeed({ items: [] });

  if (number)
    return numbered(repositories, number).pipe(
      Effect.map((list) => ({
        ...list,
        items: list.items.toSorted(
          (left, right) => openFirst(left, right) || byUpdate(left, right),
        ),
      })),
    );

  const states = text ? (["open", "closed"] as const) : (["open"] as const);
  const only = kind ? `is:${kind === "issue" ? "issue" : "pr"} ` : "";
  const order = text ? "" : " sort:updated-desc";
  const terms = text ? `${text.slice(0, 200)} ` : "";

  return collect(
    hostname,
    projects,
    repositoryQualifiers(repositories, `${only}is:closed${order}`.length).flatMap((group) =>
      states.map((state) =>
        runSearch(
          hostname,
          { query: `${terms}${only}is:${state} ${group}${order}`, relation: null },
          { size: searchLimit, pages: 1 },
        ),
      ),
    ),
  ).pipe(
    Effect.map((list) => ({
      ...list,
      items: (text ? list.items.toSorted(openFirst) : list.items.toSorted(byUpdate)).slice(
        0,
        searchLimit,
      ),
    })),
  );
}
