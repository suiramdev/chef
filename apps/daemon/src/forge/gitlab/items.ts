import type {
  ForgeItem,
  ForgeItemKind,
  ForgeItemRelation,
  ForgeItemScope,
  ForgeItems,
} from "@chef/domain";
import { Effect, Match, Option, Result, Schema } from "effect";

import type { ItemList, ListedItem } from "../adapter";
import { httpsUrl } from "../remote";
import { glabJson, glabFailureKind } from "./glab";
import { projectPath } from "./merge-requests";

type Problem = ForgeItems["problems"][number];

type Collection = "merge_requests" | "issues";

const Label = Schema.Struct({ name: Schema.String, color: Schema.String });

export const Item = Schema.Struct({
  iid: Schema.Int,
  title: Schema.String,
  description: Schema.NullOr(Schema.String),
  web_url: Schema.String,
  state: Schema.optional(Schema.String),
  created_at: Schema.String,
  updated_at: Schema.String,
  author: Schema.NullOr(Schema.Struct({ username: Schema.String })),
  references: Schema.optional(Schema.Struct({ full: Schema.String })),
  labels: Schema.optional(Schema.Array(Label)),
  user_notes_count: Schema.optional(Schema.Int),
  draft: Schema.optional(Schema.Boolean),
  work_in_progress: Schema.optional(Schema.Boolean),
  has_conflicts: Schema.optional(Schema.Boolean),
  source_branch: Schema.optional(Schema.String),
});

export const CurrentUser = Schema.Struct({ username: Schema.String });

const searchLimit = 20;

const listQuery = (state: string, perPage = 100) =>
  `state=${state}&order_by=updated_at&sort=desc&per_page=${perPage}&with_labels_details=true`;

const kinds: Record<Collection, ForgeItem["kind"]> = {
  merge_requests: "pull-request",
  issues: "issue",
};

const scopeStates: Record<ForgeItemScope["state"], Record<Collection, string>> = {
  open: { merge_requests: "opened", issues: "opened" },
  closed: { merge_requests: "all", issues: "closed" },
};

type Listing = {
  collection: Collection;
  relation: ForgeItemRelation | null;
  endpoint: string;
};

function involvingListings(
  username: string,
  state: ForgeItemScope["state"],
): ReadonlyArray<Listing> {
  const mergeRequests = listQuery(scopeStates[state].merge_requests);
  const issues = listQuery(scopeStates[state].issues);

  return [
    {
      collection: "merge_requests",
      relation: "review-requested",
      endpoint: `merge_requests?scope=all&reviewer_username=${encodeURIComponent(username)}&${mergeRequests}`,
    },
    {
      collection: "merge_requests",
      relation: "assigned",
      endpoint: `merge_requests?scope=assigned_to_me&${mergeRequests}`,
    },
    {
      collection: "merge_requests",
      relation: "authored",
      endpoint: `merge_requests?scope=created_by_me&${mergeRequests}`,
    },
    {
      collection: "issues",
      relation: "assigned",
      endpoint: `issues?scope=assigned_to_me&${issues}`,
    },
    {
      collection: "issues",
      relation: "authored",
      endpoint: `issues?scope=created_by_me&${issues}`,
    },
  ];
}

const repositoriesOn = (hostname: string, projects: ReadonlyMap<string, string>) =>
  [...projects.keys()]
    .filter((key) => key.startsWith(`${hostname}/`))
    .map((key) => key.slice(hostname.length + 1));

const repositoryListings = (
  repositories: ReadonlyArray<string>,
  collections: ReadonlyArray<Collection>,
  query: (collection: Collection) => string,
): ReadonlyArray<Listing> =>
  repositories.flatMap((repository) =>
    collections.map((collection) => ({
      collection,
      relation: null,
      endpoint: `${projectPath(repository)}/${collection}?${query(collection)}`,
    })),
  );

export function itemRepository(
  item: Pick<typeof Item.Type, "references" | "web_url">,
): string | null {
  const reference = item.references && /^(.+)[!#]\d+$/.exec(item.references.full)?.[1];

  if (reference) return reference;
  const url = httpsUrl(item.web_url);

  return url ? (new URL(url).pathname.split("/-/")[0]?.replace(/^\/+/, "") ?? null) : null;
}

export const itemState = (state: string | undefined): ForgeItem["state"] =>
  Match.value(state).pipe(
    Match.withReturnType<ForgeItem["state"]>(),
    Match.when("merged", () => "merged"),
    Match.whenOr("closed", "locked", () => "closed"),
    Match.orElse(() => "open"),
  );

export const itemLabels = (labels: ReadonlyArray<typeof Label.Type>) =>
  labels.map((label) => ({ name: label.name, color: label.color.replace(/^#/, "") }));

function itemFrom(
  hostname: string,
  kind: ForgeItem["kind"],
  item: typeof Item.Type,
  repository: string,
  url: string,
  projectId: string | null,
): Omit<ListedItem, "relations"> {
  return {
    kind,
    provider: "gitlab",
    hostname,
    repository,
    projectId,
    number: item.iid,
    state: itemState(item.state),
    conflicting: item.has_conflicts ?? false,
    title: item.title,
    body: item.description ?? "",
    url,
    author: item.author?.username ?? null,
    draft: kind === "pull-request" && (item.draft ?? item.work_in_progress ?? false),
    labels: itemLabels(item.labels ?? []),
    comments: item.user_notes_count ?? 0,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
    branch: kind === "pull-request" ? (item.source_branch ?? null) : null,
    checks: null,
    review: null,
  };
}

function problemFrom(hostname: string, cause: unknown): Problem {
  return Match.value(glabFailureKind(cause)).pipe(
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
  );
}

const isInaccessible = (cause: unknown) =>
  ["not-found", "forbidden"].includes(glabFailureKind(cause));

function loadListings(
  hostname: string,
  projects: ReadonlyMap<string, string>,
  listings: ReadonlyArray<Listing>,
  paginate: boolean,
): Effect.Effect<ItemList> {
  return Effect.forEach(
    listings,
    (listing) =>
      glabJson(Schema.Array(Item), hostname, listing.endpoint, { paginate }).pipe(
        Effect.map((items) => ({ listing, items })),
        Effect.result,
      ),
    { concurrency: 6 },
  ).pipe(
    Effect.map((results) => {
      const loaded = results.filter(Result.isSuccess).map(({ success }) => success);
      const failures = results.filter(Result.isFailure).map(({ failure }) => failure);
      const cause =
        failures.find((failure) => !isInaccessible(failure)) ??
        (loaded.length === 0 ? failures[0] : undefined);

      const found = new Map<string, ListedItem>();

      for (const { listing, items } of loaded)
        for (const item of items) {
          const kind = kinds[listing.collection];
          const repository = itemRepository(item);
          const url = httpsUrl(item.web_url);
          const key = repository ? `${hostname}/${repository}`.toLowerCase() : "";

          if (!repository || !url || !projects.has(key)) continue;
          const id = `${kind}:${key}#${item.iid}`;
          const known = found.get(id);
          const relations = listing.relation ? [listing.relation] : [];

          found.set(
            id,
            known
              ? { ...known, relations: [...known.relations, ...relations] }
              : {
                  ...itemFrom(hostname, kind, item, repository, url, projects.get(key) ?? null),
                  relations,
                },
          );
        }

      const items = [...found.values()];

      return cause === undefined ? { items } : { items, problem: problemFrom(hostname, cause) };
    }),
  );
}

export function gitlabForgeItems(
  hostname: string,
  projects: ReadonlyMap<string, string>,
  scope: ForgeItemScope = { involving: true, state: "open" },
): Effect.Effect<ItemList> {
  const listed = scope.involving
    ? glabJson(CurrentUser, hostname, "user").pipe(
        Effect.flatMap(({ username }) =>
          loadListings(
            hostname,
            projects,
            involvingListings(username, scope.state),
            scope.state === "open",
          ),
        ),
        Effect.catch((cause) =>
          Effect.succeed<ItemList>({ items: [], problem: problemFrom(hostname, cause) }),
        ),
      )
    : loadListings(
        hostname,
        projects,
        repositoryListings(
          repositoriesOn(hostname, projects),
          ["merge_requests", "issues"],
          (collection) => listQuery(scopeStates[scope.state][collection]),
        ),
        false,
      );

  return listed.pipe(
    Effect.map((list) => ({
      ...list,
      items: list.items.filter((item) => (item.state === "open") === (scope.state === "open")),
    })),
  );
}

type Exact = { repository: string | null; collections: ReadonlyArray<Collection>; number: string };

function pastedItem(
  hostname: string,
  repositories: ReadonlyArray<string>,
  query: string,
): Option.Option<Exact> {
  const url = new URL(query);
  const [, path, page, number] =
    /^\/(.+?)(?:\/-)?\/(merge_requests|issues|work_items)\/(\d+)(?:\/|$)/.exec(url.pathname) ?? [];

  if (url.hostname.toLowerCase() !== hostname || !path || !number) return Option.none();
  const location = `/${path.toLowerCase()}`;

  return Option.fromNullishOr(
    repositories
      .filter((repository) => location.endsWith(`/${repository}`))
      .toSorted((left, right) => right.length - left.length)[0],
  ).pipe(
    Option.map((repository) => ({
      repository,
      collections: [page === "merge_requests" ? "merge_requests" : "issues"],
      number,
    })),
  );
}

const numberCollections: Partial<Record<string, ReadonlyArray<Collection>>> = {
  "#": ["issues"],
  "!": ["merge_requests"],
};

const kindCollections: Record<ForgeItemKind, Collection> = {
  "pull-request": "merge_requests",
  issue: "issues",
};

export function searchGitlabItems(
  hostname: string,
  projects: ReadonlyMap<string, string>,
  query: string,
  kind?: ForgeItemKind,
): Effect.Effect<ItemList> {
  const text = query.trim();
  const repositories = repositoriesOn(hostname, projects);
  const wanted = (collections: ReadonlyArray<Collection>) =>
    kind ? collections.filter((collection) => collection === kindCollections[kind]) : collections;

  const pasted = httpsUrl(text) !== null;
  const typed = /^([#!]?)(\d+)$/.exec(text);

  const exact: Option.Option<Exact> = pasted
    ? pastedItem(hostname, repositories, text)
    : typed
      ? Option.some({
          repository: null,
          collections: numberCollections[typed[1] ?? ""] ?? ["merge_requests", "issues"],
          number: typed[2] ?? "",
        })
      : Option.none();

  if (pasted && Option.isNone(exact)) return Effect.succeed({ items: [] });

  const listings = Option.match(exact, {
    onSome: ({ repository, collections, number }) =>
      repositoryListings(
        repository ? [repository] : repositories,
        wanted(collections),
        () => `iids%5B%5D=${number}&${listQuery("all", 1)}`,
      ),
    onNone: () =>
      repositoryListings(repositories, wanted(["merge_requests", "issues"]), () =>
        text
          ? `search=${encodeURIComponent(text)}&${listQuery("all", searchLimit)}`
          : listQuery("opened", searchLimit),
      ),
  });

  return loadListings(hostname, projects, listings, false).pipe(
    Effect.map((list) => ({
      ...list,
      items: list.items
        .toSorted(
          (left, right) =>
            Number(right.state === "open") - Number(left.state === "open") ||
            right.updatedAt.localeCompare(left.updatedAt),
        )
        .slice(0, searchLimit),
    })),
  );
}
