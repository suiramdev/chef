import type { ForgeItem, ForgeItemRelation, ForgeItems } from "@chef/domain";
import { Effect, Match, Schema } from "effect";

import { httpsUrl } from "../remote";
import { glabJson, glabFailureKind } from "./glab";

type Problem = ForgeItems["problems"][number];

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
