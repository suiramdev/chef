/// <reference types="bun-types" />

import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { ForgeItemAction, ForgeItemTarget } from "@chef/domain";
import { Effect, Schema } from "effect";

import { githubAdapter } from "../src/forge/github/item";
import { runPromise } from "../src/shared/errors";

const fixture = fileURLToPath(new URL("./fixtures/fake-gh.mjs", import.meta.url));
const saved = { ...process.env };
const hostname = "github.com";
const projectId = "00000000-0000-4000-8000-000000000002";

const projects = new Map([
  ["github.com/acme/app", projectId],
  ["github.com/acme/docs", projectId],
  ["gitlab.com/acme/other", projectId],
]);

const target: ForgeItemTarget = {
  provider: "github",
  hostname,
  repository: "acme/app",
  kind: "pull-request",
  number: 12,
};

type Json =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };

type Reply = { match: ReadonlyArray<string>; body: Json };

const GhCall = Schema.fromJsonString(
  Schema.Struct({
    hostname: Schema.String,
    method: Schema.String,
    endpoint: Schema.String,
    args: Schema.Array(Schema.String),
    input: Schema.Unknown,
    inputPath: Schema.NullOr(Schema.String),
  }),
);

let directory: string;
let bin: string;
let routes: string;
let log: string;

async function serve(
  graphql: ReadonlyArray<Reply> = [],
  entries: Record<string, Json> = {},
  mode: "ok" | "sign-in" = "ok",
) {
  await writeFile(routes, JSON.stringify({ mode, routes: entries, graphql }));
}

const calls = async () =>
  (await readFile(log, "utf8").catch(() => ""))
    .split("\n")
    .filter(Boolean)
    .map((line) => Schema.decodeUnknownSync(GhCall)(line));

const writes = async () =>
  (await calls())
    .filter(({ method }) => method !== "GET" && method !== "GRAPHQL")
    .map(({ method, endpoint, input }) => ({ method, endpoint, input }));

const searches = async () =>
  (await calls()).flatMap(({ args }) =>
    args.filter((arg) => arg.startsWith("search=")).map((arg) => arg.slice("search=".length)),
  );

const refusal = (effect: Effect.Effect<unknown, unknown>, doing: string) =>
  runPromise(
    Effect.match(effect, {
      onSuccess: () => "succeeded",
      onFailure: (cause) => githubAdapter.failure(cause, hostname, doing),
    }),
  );

const act = (action: ForgeItemAction, on = target) => githubAdapter.act(on, action);

const listed = (number: number, title: string, updatedAt: string, repository = "acme/app") => ({
  number,
  title,
  body: "",
  url: `https://github.com/${repository}/issues/${number}`,
  createdAt: "2026-10-01T09:00:00Z",
  updatedAt,
  author: { login: "grace" },
  repository: { nameWithOwner: repository },
  labels: { nodes: [{ name: "bug", color: "d73a4a" }] },
  comments: { totalCount: 2 },
});

const issueNode = (number: number, state: string, updatedAt: string, repository?: string) => ({
  __typename: "Issue",
  ...listed(number, `Issue ${number}`, updatedAt, repository),
  state,
});

const pullNode = (number: number, state: string, updatedAt: string, repository?: string) => ({
  __typename: "PullRequest",
  ...listed(number, `Pull ${number}`, updatedAt, repository),
  state,
  mergeable: "CONFLICTING",
  isDraft: false,
  headRefName: "feature/login",
  reviewDecision: "REVIEW_REQUIRED",
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] },
});

const found = (nodes: ReadonlyArray<Json>, endCursor: string | null = null): Json => ({
  data: { search: { pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes } },
});

const pullRequestFields = {
  id: "PR_12",
  number: 12,
  title: "Add login",
  body: "Adds **login**.",
  url: "https://github.com/acme/app/pull/12",
  state: "OPEN",
  isDraft: false,
  baseRepository: {
    nameWithOwner: "acme/app",
    mergeCommitAllowed: false,
    squashMergeAllowed: true,
    rebaseMergeAllowed: false,
  },
  baseRefName: "main",
  headRefName: "feature/login",
  headRefOid: "abc123",
  mergeable: "MERGEABLE",
  mergeStateStatus: "CLEAN",
  reviewDecision: "CHANGES_REQUESTED",
  additions: 10,
  deletions: 2,
  changedFiles: 1,
};

const currentPullRequest: Reply = {
  match: ["pullRequest(number: 12)", "headRefOid"],
  body: { data: { repository: { pullRequest: pullRequestFields } } },
};

const shared = {
  createdAt: "2026-10-01T09:00:00Z",
  updatedAt: "2026-10-05T09:00:00Z",
  locked: true,
  viewerCanUpdate: false,
  author: { login: "grace" },
  authorAssociation: "MEMBER",
  reactions: { totalCount: 3 },
  labels: { nodes: [{ name: "bug", color: "d73a4a" }] },
  assignees: { nodes: [{ login: "ada" }] },
  milestone: { title: "v1" },
  participants: { nodes: [{ login: "grace" }, { login: "ada" }] },
  comments: { totalCount: 1 },
};

const commit = {
  oid: "abc123def",
  abbreviatedOid: "abc123d",
  messageHeadline: "Add the form",
  committedDate: "2026-10-01T08:00:00Z",
  url: "https://github.com/acme/app/commit/abc123def",
  author: { name: "Grace H", user: null },
};

const comment = (id: string, createdAt: string, author: string | null, state = "SUBMITTED") => ({
  id,
  createdAt,
  state,
  author: author === null ? null : { login: author },
  body: `Comment ${id}`,
});

beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "chef-gh-items-"));
  bin = path.join(directory, "bin");
  routes = path.join(directory, "routes.json");
  log = path.join(directory, "gh.log");

  await mkdir(bin);
  await copyFile(fixture, path.join(bin, "gh"));
  await chmod(path.join(bin, "gh"), 0o755);

  process.env.FAKE_GH_ROUTES = routes;
  process.env.FAKE_GH_LOG = log;
  process.env.PATH = `${bin}${path.delimiter}${saved.PATH ?? ""}`;
});

beforeEach(async () => {
  await rm(log, { force: true });
});

afterAll(async () => {
  process.env = saved;
  await rm(directory, { recursive: true, force: true });
});

test("the involving list merges a pull request's relations and ignores unknown repositories", async () => {
  await serve([
    {
      match: ["search=is:pr", "review-requested:@me"],
      body: found([
        pullNode(8, "OPEN", "2026-10-08T09:00:00Z"),
        pullNode(9, "OPEN", "2026-10-09T09:00:00Z", "else/where"),
      ]),
    },
    {
      match: ["search=is:pr", "assignee:@me"],
      body: found([pullNode(8, "OPEN", "2026-10-08T09:00:00Z")]),
    },
    {
      match: ["search=is:issue", "author:@me"],
      body: found([issueNode(4, "OPEN", "2026-10-10T09:00:00Z")]),
    },
    { match: ["search="], body: found([]) },
  ]);

  const result = await runPromise(
    githubAdapter.list(hostname, projects, { involving: true, state: "open" }),
  );

  expect(result.problem).toBeUndefined();
  expect(result.items).toMatchObject([
    { kind: "issue", number: 4, relations: ["authored"], checks: null, conflicting: false },
    {
      kind: "pull-request",
      number: 8,
      projectId,
      state: "open",
      conflicting: true,
      checks: "failure",
      review: "review-required",
      relations: ["review-requested", "assigned"],
    },
  ]);

  expect((await searches()).some((search) => search.includes("repo:"))).toBe(false);
});

test("the everything list follows pages of a repository's pull requests", async () => {
  await serve([
    {
      match: ["search=is:pr", "repo:acme/app", "after=next"],
      body: found([pullNode(2, "OPEN", "2026-10-02T09:00:00Z")]),
    },
    {
      match: ["search=is:pr", "repo:acme/app"],
      body: found([pullNode(3, "OPEN", "2026-10-03T09:00:00Z")], "next"),
    },
    {
      match: ["search=is:pr", "author:@me"],
      body: found([pullNode(2, "OPEN", "2026-10-02T09:00:00Z")]),
    },
    { match: ["search="], body: found([]) },
  ]);

  const result = await runPromise(
    githubAdapter.list(hostname, projects, { involving: false, state: "open" }),
  );

  expect(result.items.map(({ number, relations }) => ({ number, relations }))).toEqual([
    { number: 3, relations: [] },
    { number: 2, relations: ["authored"] },
  ]);
});

test("the closed list of many repositories keeps every search under GitHub's limit", async () => {
  await serve([
    {
      match: ["search=is:pr is:closed", "repo:acme/repository-29"],
      body: found([pullNode(5, "MERGED", "2026-10-02T09:00:00Z", "acme/repository-29")]),
    },
    { match: ["search="], body: found([]) },
  ]);

  const many = new Map(
    Array.from({ length: 30 }, (_, index) => [`github.com/acme/repository-${index}`, projectId]),
  );

  const result = await runPromise(
    githubAdapter.list(hostname, many, { involving: false, state: "closed" }),
  );

  const scoped = (await searches()).filter((search) => search.includes("repo:"));

  expect(result.items).toMatchObject([{ number: 5, state: "merged" }]);
  expect(scoped.every((search) => search.length < 256 && search.includes("is:closed"))).toBe(true);
  expect(new Set(scoped.flatMap((search) => search.match(/repo:\S+/g) ?? [])).size).toBe(30);
});

test("a signed-out gh becomes a sign-in problem", async () => {
  await serve([], {}, "sign-in");

  expect(
    await runPromise(githubAdapter.list(hostname, projects, { involving: true, state: "open" })),
  ).toEqual({
    items: [],
    problem: {
      hostname,
      reason: "sign-in",
      message:
        "Sign in with gh auth login --hostname github.com to see your pull requests and issues.",
    },
  });

  expect(await refusal(githubAdapter.item(target), "load this pull request")).toBe(
    "Sign in with gh auth login --hostname github.com to load this pull request.",
  );
});

test("a number finds that item in each repository that has it, open first", async () => {
  await serve([
    {
      match: ["issueOrPullRequest(number: 12)", "name0=app", "name1=docs"],
      body: {
        data: {
          repository0: { issueOrPullRequest: pullNode(12, "MERGED", "2026-10-08T09:00:00Z") },
          repository1: {
            issueOrPullRequest: issueNode(12, "OPEN", "2026-10-01T09:00:00Z", "acme/docs"),
          },
        },
      },
    },
    {
      match: ["issueOrPullRequest(number: 7)"],
      body: {
        data: {
          repository0: { issueOrPullRequest: issueNode(7, "OPEN", "2026-10-08T09:00:00Z") },
          repository1: { issueOrPullRequest: null },
        },
        errors: [{ type: "NOT_FOUND", message: "Could not resolve to an issue" }],
      },
    },
  ]);

  const twelve = await runPromise(githubAdapter.search(hostname, projects, "#12"));
  const seven = await runPromise(githubAdapter.search(hostname, projects, "7"));

  expect(twelve.items.map(({ repository, state }) => `${repository} ${state}`)).toEqual([
    "acme/docs open",
    "acme/app merged",
  ]);

  const issues = await runPromise(githubAdapter.search(hostname, projects, "12", "issue"));

  expect(issues.items.map(({ repository }) => repository)).toEqual(["acme/docs"]);

  expect(seven).toMatchObject({ items: [{ number: 7 }] });
  expect(seven.problem).toBeUndefined();
});

test("a pasted URL finds its item only when Chef knows the repository", async () => {
  await serve([
    {
      match: ["issueOrPullRequest(number: 12)", "name0=app"],
      body: {
        data: {
          repository0: { issueOrPullRequest: pullNode(12, "OPEN", "2026-10-08T09:00:00Z") },
        },
      },
    },
  ]);

  const known = await runPromise(
    githubAdapter.search(hostname, projects, "https://github.com/Acme/App/pull/12/files#diff"),
  );

  const unknown = await runPromise(
    githubAdapter.search(hostname, projects, "https://github.com/else/where/pull/12"),
  );

  expect(known.items.map(({ number }) => number)).toEqual([12]);
  expect(unknown).toEqual({ items: [] });
  expect(await calls()).toHaveLength(1);
});

test("a pull request's detail reads as its conversation, oldest first", async () => {
  await serve([
    {
      match: ["item: pullRequest(number: 12)"],
      body: {
        data: {
          viewer: { login: "ada" },
          repository: {
            nameWithOwner: "acme/app",
            viewerPermission: "READ",
            isArchived: false,
            item: {
              ...pullRequestFields,
              ...shared,
              commits: {
                nodes: [
                  {
                    commit: {
                      statusCheckRollup: {
                        contexts: {
                          pageInfo: { hasNextPage: false, endCursor: null },
                          nodes: [
                            {
                              __typename: "CheckRun",
                              name: "test",
                              status: "COMPLETED",
                              conclusion: "FAILURE",
                              detailsUrl: "https://github.com/acme/app/actions/runs/1/job/2",
                              startedAt: "2026-10-01T09:00:00Z",
                              completedAt: "2026-10-01T09:01:30Z",
                            },
                          ],
                        },
                      },
                    },
                  },
                ],
              },
              timelineItems: {
                pageInfo: { hasPreviousPage: true },
                nodes: [
                  { __typename: "PullRequestCommit", commit },
                  {
                    __typename: "IssueComment",
                    id: "IC_1",
                    createdAt: "2026-10-02T09:00:00Z",
                    author: null,
                    authorAssociation: "NONE",
                    body: "Nice",
                    reactions: { totalCount: 1 },
                  },
                  {
                    __typename: "PullRequestReview",
                    id: "PRR_empty",
                    createdAt: "2026-10-03T09:00:00Z",
                    submittedAt: "2026-10-03T09:00:00Z",
                    author: { login: "linus" },
                    state: "COMMENTED",
                    body: "",
                  },
                  {
                    __typename: "PullRequestReview",
                    id: "PRR_pending",
                    createdAt: "2026-10-03T09:00:00Z",
                    submittedAt: null,
                    author: { login: "ada" },
                    state: "PENDING",
                    body: "Not sent yet",
                  },
                  {
                    __typename: "PullRequestReview",
                    id: "PRR_1",
                    createdAt: "2026-10-03T10:00:00Z",
                    submittedAt: "2026-10-04T10:00:00Z",
                    author: { login: "linus" },
                    state: "CHANGES_REQUESTED",
                    body: "Please fix",
                  },
                  {
                    __typename: "LabeledEvent",
                    id: "LE_1",
                    createdAt: "2026-10-04T11:00:00Z",
                    actor: { login: "grace" },
                    label: { name: "bug", color: "d73a4a" },
                  },
                  {
                    __typename: "CrossReferencedEvent",
                    id: "CRE_1",
                    createdAt: "2026-10-04T12:00:00Z",
                    actor: { login: "grace" },
                    source: {
                      number: 3,
                      title: "Login",
                      repository: { nameWithOwner: "acme/app" },
                    },
                  },
                ],
              },
              linked: {
                nodes: [
                  {
                    number: 3,
                    title: "Login",
                    url: "https://github.com/acme/app/issues/3",
                    state: "OPEN",
                    repository: { nameWithOwner: "acme/app" },
                  },
                ],
              },
              headRepository: null,
              baseRef: { refUpdateRule: { requiredApprovingReviewCount: 2 } },
              history: { totalCount: 1, nodes: [{ commit }] },
              reviewThreads: {
                pageInfo: { hasPreviousPage: false },
                nodes: [
                  {
                    id: "PRRT_1",
                    path: "src/login.ts",
                    line: null,
                    originalLine: 5,
                    diffSide: "LEFT",
                    subjectType: "LINE",
                    isOutdated: true,
                    isResolved: false,
                    viewerCanResolve: true,
                    viewerCanUnresolve: false,
                    hunk: { nodes: [{ diffHunk: "@@ -1 +1 @@" }] },
                    comments: {
                      nodes: [
                        comment("C1", "2026-10-03T09:30:00Z", "linus"),
                        comment("C2", "2026-10-03T09:40:00Z", null),
                        comment("C3", "2026-10-03T09:50:00Z", "ada", "PENDING"),
                      ],
                    },
                  },
                ],
              },
              reviewRequests: {
                nodes: [
                  { requestedReviewer: { login: "ada" } },
                  { requestedReviewer: { combinedSlug: "acme/core" } },
                  { requestedReviewer: null },
                ],
              },
              latestOpinionatedReviews: {
                nodes: [
                  { state: "CHANGES_REQUESTED", author: { login: "linus" } },
                  { state: "APPROVED", author: { login: "ada" } },
                ],
              },
              latestReviews: { nodes: [{ state: "COMMENTED", author: { login: "bot" } }] },
            },
          },
        },
      },
    },
  ]);

  const item = await runPromise(githubAdapter.item(target));

  expect(item).toMatchObject({
    kind: "pull-request",
    state: "open",
    role: "Member",
    assignees: ["ada"],
    milestone: "v1",
    timelineTruncated: true,
    viewer: { name: "ada", canWrite: false, canEdit: false, canComment: false },
    linked: [{ kind: "issue", repository: "acme/app", number: 3, state: "open", draft: false }],
    pullRequest: {
      mergeMethods: ["squash"],
      headRepository: null,
      checks: [{ name: "test", state: "failure", seconds: 90 }],
      commits: [{ sha: "abc123def", author: "Grace H" }],
      reviewers: [
        { name: "ada", state: "waiting" },
        { name: "acme/core", state: "waiting" },
        { name: "linus", state: "changes-requested" },
        { name: "bot", state: "commented" },
      ],
      approvals: { given: 1, required: 2 },
      pipeline: null,
    },
  });

  expect(item.timeline).toMatchObject([
    { type: "event", event: "committed", detail: "Add the form" },
    { type: "comment", id: "IC_1", author: null, role: null, reactions: 1 },
    {
      type: "thread",
      id: "PRRT_1",
      path: "src/login.ts",
      line: 5,
      side: "old",
      diff: "@@ -1 +1 @@",
      outdated: true,
      resolvable: true,
      comments: [
        { id: "C1", author: "linus" },
        { id: "C2", author: null },
      ],
    },
    { type: "review", id: "PRR_1", verdict: "changes-requested", body: "Please fix" },
    { type: "event", event: "labeled", label: { name: "bug" } },
    { type: "event", event: "referenced", detail: "#3 Login" },
  ]);
});

test("an issue's detail links the pull requests that close it", async () => {
  await serve([
    {
      match: ["item: issue(number: 3)"],
      body: {
        data: {
          viewer: { login: "ada" },
          repository: {
            nameWithOwner: "acme/app",
            viewerPermission: "WRITE",
            isArchived: false,
            item: {
              ...shared,
              title: "Login",
              body: "We need it",
              url: "https://github.com/acme/app/issues/3",
              state: "CLOSED",
              timelineItems: {
                pageInfo: { hasPreviousPage: false },
                nodes: [
                  {
                    __typename: "ClosedEvent",
                    id: "CE_1",
                    createdAt: "2026-10-04T12:00:00Z",
                    actor: null,
                  },
                ],
              },
              linked: {
                nodes: [
                  {
                    number: 12,
                    title: "Add login",
                    url: "https://github.com/acme/app/pull/12",
                    state: "MERGED",
                    isDraft: false,
                    repository: { nameWithOwner: "acme/app" },
                  },
                ],
              },
            },
          },
        },
      },
    },
  ]);

  expect(
    await runPromise(githubAdapter.item({ ...target, kind: "issue", number: 3 })),
  ).toMatchObject({
    kind: "issue",
    number: 3,
    state: "closed",
    viewer: { canWrite: true, canComment: true },
    linked: [{ kind: "pull-request", number: 12, state: "merged" }],
    timeline: [{ type: "event", event: "closed", author: null }],
    pullRequest: null,
  });
});

test("changed files keep renames and omitted patches", async () => {
  await serve([], {
    "GET repos/acme/app/pulls/12/files?per_page=100&page=1": [
      {
        filename: "b.ts",
        previous_filename: "a.ts",
        status: "renamed",
        additions: 1,
        deletions: 0,
        patch: "@@ -1 +1,2 @@",
      },
      { filename: "logo.png", status: "removed", additions: 0, deletions: 0 },
    ],
  });

  expect(await runPromise(githubAdapter.files(target))).toEqual({
    truncated: false,
    files: [
      {
        path: "b.ts",
        originalPath: "a.ts",
        status: "renamed",
        additions: 1,
        deletions: 0,
        patch: "@@ -1 +1,2 @@",
      },
      {
        path: "logo.png",
        originalPath: null,
        status: "deleted",
        additions: 0,
        deletions: 0,
        patch: null,
      },
    ],
  });
});

test("a review is sent once with its line comments on the right side", async () => {
  await serve([], { "POST repos/acme/app/pulls/12/reviews": { id: 1 } });

  await runPromise(
    act({
      type: "review",
      verdict: "request-changes",
      body: "Please fix",
      headCommit: "abc123",
      comments: [
        { path: "a.ts", originalPath: null, line: 4, otherLine: null, side: "old", body: "Why?" },
        { path: "a.ts", originalPath: null, line: 9, otherLine: 7, side: "new", body: "Typo" },
      ],
    }),
  );

  expect(await writes()).toEqual([
    {
      method: "POST",
      endpoint: "repos/acme/app/pulls/12/reviews",
      input: {
        commit_id: "abc123",
        event: "REQUEST_CHANGES",
        body: "Please fix",
        comments: [
          { path: "a.ts", line: 4, side: "LEFT", body: "Why?" },
          { path: "a.ts", line: 9, side: "RIGHT", body: "Typo" },
        ],
      },
    },
  ]);

  const [call] = await calls();

  expect(call?.inputPath && existsSync(call.inputPath)).toBe(false);
});

test("empty writing never reaches GitHub", async () => {
  await serve();

  const review = { type: "review", headCommit: "abc123", comments: [] } as const;

  expect(await refusal(act({ type: "comment", body: "  " }), "post this comment")).toBe(
    "Write a comment first.",
  );

  expect(await refusal(act({ type: "edit", title: " ", body: "" }), "save this")).toBe(
    "Enter a title of 256 characters or fewer.",
  );

  expect(
    await refusal(act({ ...review, verdict: "comment", body: " " }), "submit this review"),
  ).toBe("Write a comment or add one on a line before you submit this review.");

  expect(await calls()).toEqual([]);
});

test("merging refuses a moved head and a method the repository doesn't allow", async () => {
  await serve([currentPullRequest]);

  expect(
    await refusal(
      act({ type: "merge", headCommit: "old999", method: "squash" }),
      "merge this pull request",
    ),
  ).toBe("New commits reached #12 since you loaded it. Refresh and review them, then merge.");

  expect(
    await refusal(
      act({ type: "merge", headCommit: "abc123", method: "rebase" }),
      "merge this pull request",
    ),
  ).toBe("acme/app doesn't allow rebase merges. Choose another merge method.");

  expect((await calls()).some(({ args }) => args.join(" ").includes("mergePullRequest"))).toBe(
    false,
  );
});

test("setting reviewers only asks for the difference", async () => {
  await serve([], {
    "GET repos/acme/app/pulls/12/requested_reviewers": {
      users: [{ login: "Ada" }, { login: "linus" }],
      teams: [{ slug: "core" }],
    },
    "POST repos/acme/app/pulls/12/requested_reviewers": {},
    "DELETE repos/acme/app/pulls/12/requested_reviewers": {},
  });

  await runPromise(act({ type: "set-reviewers", reviewers: ["ada", "acme/core", "grace"] }));

  expect((await writes()).map(({ method, input }) => ({ method, input }))).toEqual([
    { method: "POST", input: { reviewers: ["grace"], team_reviewers: [] } },
    { method: "DELETE", input: { reviewers: ["linus"], team_reviewers: [] } },
  ]);
});

test("retrying checks reruns only the head commit's failed runs", async () => {
  const runs = "GET repos/acme/app/actions/runs?head_sha=abc123&per_page=100";

  await serve([currentPullRequest], {
    [runs]: {
      workflow_runs: [
        { id: 1, conclusion: "success" },
        { id: 2, conclusion: "failure" },
        { id: 3, conclusion: null },
      ],
    },
    "POST repos/acme/app/actions/runs/2/rerun-failed-jobs": {},
  });

  await runPromise(act({ type: "retry-checks" }));

  expect((await writes()).map(({ endpoint }) => endpoint)).toEqual([
    "repos/acme/app/actions/runs/2/rerun-failed-jobs",
  ]);

  await serve([currentPullRequest], { [runs]: { workflow_runs: [] } });

  expect(await refusal(act({ type: "retry-checks" }), "retry the checks")).toBe(
    "This pull request's latest commit has no failed GitHub Actions runs to retry.",
  );
});

test("GitHub's refusals read as sentences", async () => {
  await serve([], {
    "POST repos/acme/app/issues/12/comments": {
      status: 403,
      error: { message: "Resource not accessible" },
    },
    "POST repos/acme/app/pulls/12/reviews": {
      status: 422,
      error: {
        message: "Unprocessable Entity",
        errors: ["Can not approve your own pull request"],
      },
    },
  });

  expect(await refusal(act({ type: "comment", body: "Hi" }), "post this comment")).toBe(
    "You don't have permission to post this comment on GitHub.",
  );

  expect(
    await refusal(
      act({ type: "review", verdict: "approve", body: "", headCommit: "abc123", comments: [] }),
      "submit this review",
    ),
  ).toBe("GitHub couldn't submit this review: Can not approve your own pull request");

  expect(await refusal(act({ type: "set-open", open: false }), "close this")).toBe(
    "GitHub can't find this with your gh sign-in. Check your access.",
  );
});

test("an opened pull request survives an extra GitHub refuses", async () => {
  await serve([], {
    "POST repos/acme/app/pulls": {
      number: 13,
      html_url: "https://github.com/acme/app/pull/13",
    },
    "POST repos/acme/app/pulls/13/requested_reviewers": {
      status: 422,
      error: { message: "Reviews may only be requested from collaborators." },
    },
    "PATCH repos/acme/app/issues/13": { assignees: [] },
    "POST repos/acme/app/issues/13/labels": [],
  });

  const opened = await runPromise(
    githubAdapter.open({
      type: "open-pull-request",
      repository: { provider: "github", hostname, repository: "acme/app" },
      base: "main",
      head: "feature/login",
      title: " Add login ",
      body: "Body",
      draft: true,
      reviewers: ["ada"],
      assignees: ["grace"],
      labels: ["bug"],
      milestone: null,
    }),
  );

  expect(opened).toEqual({
    number: 13,
    url: "https://github.com/acme/app/pull/13",
    problems: ["Couldn't request a review from ada.", "Couldn't assign grace."],
  });

  expect((await writes())[0]?.input).toEqual({
    title: "Add login",
    body: "Body",
    base: "main",
    head: "feature/login",
    draft: true,
  });
});

test("a failed job's log is cut to the lines around its last error", async () => {
  const stamp = "2026-10-01T09:00:00.1234567Z ";
  const lines = [
    ...Array.from({ length: 200 }, (_, index) => `line ${index}`),
    "##[group]Run bun test",
    "\u001b[31mexpected 1\u001b[0m",
    "##[endgroup]",
    "##[error]Process completed with exit code 1.",
    ...Array.from({ length: 30 }, (_, index) => `cleanup ${index}`),
  ];

  await serve([], {
    "GET repos/acme/app/actions/jobs/2/logs": lines.map((line) => `${stamp}${line}`).join("\n"),
  });

  const text = await runPromise(
    githubAdapter.checkLog(target, "https://github.com/acme/app/actions/runs/1/job/2"),
  );

  const kept = text?.split("\n") ?? [];

  expect(kept).toHaveLength(40);
  expect(kept).toContain("Run bun test");
  expect(kept).toContain("expected 1");
  expect(kept).toContain("Error: Process completed with exit code 1.");
  expect(kept.at(-1)).toBe("cleanup 4");

  for (const url of [
    "https://github.com/else/where/actions/runs/1/job/2",
    "https://ci.example.org/acme/app/actions/runs/1/job/2",
    "https://github.com/acme/app/runs/2",
  ])
    expect(await runPromise(githubAdapter.checkLog(target, url))).toBeNull();
});

test("a search for issues asks GitHub for issues only", async () => {
  await serve([
    {
      match: ["search=crash is:issue is:open", "repo:acme/app"],
      body: found([issueNode(7, "OPEN", "2026-10-08T09:00:00Z")]),
    },
    { match: ["search="], body: found([]) },
  ]);

  const result = await runPromise(githubAdapter.search(hostname, projects, "crash", "issue"));

  expect(result.items.map(({ number }) => number)).toEqual([7]);
  expect((await searches()).every((search) => search.includes("is:issue"))).toBe(true);
});
