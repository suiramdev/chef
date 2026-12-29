/// <reference types="bun-types" />

import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { ForgeItemTarget } from "@chef/domain";
import type { OpenPullRequestCommand } from "@chef/protocol";
import { Match, Schema } from "effect";

import { gitlabAdapter } from "../src/forge/gitlab/item";
import { runPromise } from "../src/shared/errors";

const fixture = fileURLToPath(new URL("./fixtures/fake-glab.mjs", import.meta.url));
const saved = { ...process.env };
const host = "gitlab.example.org";
const web = `https://${host}/group/sub/app/-`;
const projectId = "00000000-0000-4000-8000-000000000002";
const app = "projects/group%2Fsub%2Fapp";
const numeric = "projects/group%2F2048";

const projects = new Map([
  [`${host}/group/sub/app`, projectId],
  [`${host}/group/2048`, projectId],
  ["github.com/group/other", projectId],
]);

const repository = { provider: "gitlab", hostname: host, repository: "group/sub/app" } as const;
const mergeRequestTarget: ForgeItemTarget = { ...repository, kind: "pull-request", number: 87 };
const issueTarget: ForgeItemTarget = { ...repository, kind: "issue", number: 4 };

let directory: string;
let routes: string;
let log: string;

type Json =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };

const Args = Schema.fromJsonString(Schema.Array(Schema.String));

const Write = Schema.fromJsonString(
  Schema.Struct({ method: Schema.String, endpoint: Schema.String, body: Schema.Unknown }),
);

const serve = (entries: Record<string, Json>, mode: "ok" | "sign-in" = "ok") =>
  writeFile(
    routes,
    JSON.stringify({
      mode,
      routes: Object.fromEntries(
        Object.entries(entries).map(([key, value]) => [`${host} ${key}`, value]),
      ),
    }),
  );

const lines = async (file: string) =>
  (await readFile(file, "utf8").catch(() => "")).split("\n").filter(Boolean);

const invocations = async () =>
  (await lines(log)).map((line) => Schema.decodeUnknownSync(Args)(line));

const calls = async () => (await invocations()).map((args) => args.at(-1) ?? "");

const writes = async () =>
  (await lines(`${log}.bodies`)).map((line) => Schema.decodeUnknownSync(Write)(line));

beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "chef-glab-items-"));
  routes = path.join(directory, "routes.json");
  log = path.join(directory, "glab.log");
  const bin = path.join(directory, "bin");

  await mkdir(bin);
  await copyFile(fixture, path.join(bin, "glab"));
  await chmod(path.join(bin, "glab"), 0o755);

  process.env.PATH = `${bin}${path.delimiter}${saved.PATH ?? ""}`;
  process.env.FAKE_GLAB_ROUTES = routes;
  process.env.FAKE_GLAB_LOG = log;
});

beforeEach(async () => {
  await rm(log, { force: true });
  await rm(`${log}.bodies`, { force: true });
});

afterAll(async () => {
  process.env = saved;
  await rm(directory, { recursive: true, force: true });
});

const listed = (
  iid: number,
  kind: "merge_requests" | "issues",
  state: string,
  day: number,
  full = "group/sub/app",
) => ({
  iid,
  title: `${kind} ${iid}`,
  description: null,
  web_url: `https://${host}/${full}/-/${kind}/${iid}`,
  state,
  created_at: "2026-10-01T09:00:00Z",
  updated_at: `2026-10-${day}T09:00:00Z`,
  author: { username: "grace" },
  references: { full: `${full}${kind === "issues" ? "#" : "!"}${iid}` },
  labels: [{ name: "bug", color: "#d73a4a" }],
  user_notes_count: 0,
  has_conflicts: kind === "merge_requests",
});

test("a project-wide list reads every repository and survives one it can't open", async () => {
  await serve({
    [`${app}/merge_requests`]: [
      listed(1, "merge_requests", "opened", 11),
      listed(2, "merge_requests", "merged", 12),
      listed(3, "merge_requests", "closed", 13),
    ],
    [`${app}/issues`]: [listed(4, "issues", "closed", 14)],
  });

  const open = await runPromise(
    gitlabAdapter.list(host, projects, { involving: false, state: "open" }),
  );

  expect(open.problem).toBeUndefined();
  expect(open.items).toEqual([
    expect.objectContaining({ number: 1, state: "open", conflicting: true, relations: [] }),
  ]);

  const closed = await runPromise(
    gitlabAdapter.list(host, projects, { involving: false, state: "closed" }),
  );

  expect(closed.items.map(({ number, state }) => [number, state])).toEqual([
    [2, "merged"],
    [3, "closed"],
    [4, "closed"],
  ]);

  expect((await calls()).some((endpoint) => endpoint.startsWith(`${numeric}/issues`))).toBe(true);
  expect((await calls()).some((endpoint) => endpoint.includes("other"))).toBe(false);
});

test("a list reports sign-in, and a list where nothing loads reports a failure", async () => {
  await serve({}, "sign-in");

  expect(
    (await runPromise(gitlabAdapter.list(host, projects, { involving: false, state: "open" })))
      .problem?.reason,
  ).toBe("sign-in");

  await serve({});

  expect(
    (await runPromise(gitlabAdapter.list(host, projects, { involving: false, state: "open" })))
      .problem?.reason,
  ).toBe("failed");
});

test("search finds exact numbers and pasted links, and puts open items first", async () => {
  await serve({
    [`${app}/merge_requests`]: [listed(12, "merge_requests", "merged", 20)],
    [`${app}/issues`]: [listed(12, "issues", "opened", 11)],
    [`${numeric}/merge_requests`]: [],
    [`${numeric}/issues`]: [],
  });

  const search = (query: string) => runPromise(gitlabAdapter.search(host, projects, query));
  const kinds = async (query: string) => (await search(query)).items.map(({ kind }) => kind);

  expect(await kinds("12")).toEqual(["issue", "pull-request"]);
  expect(await kinds("!12")).toEqual(["pull-request"]);
  expect(await kinds("#12")).toEqual(["issue"]);

  await rm(log, { force: true });

  expect(await kinds(`${web}/merge_requests/12/diffs#note_3`)).toEqual(["pull-request"]);
  expect(await kinds(`${web}/work_items/12`)).toEqual(["issue"]);
  expect((await calls()).every((endpoint) => endpoint.startsWith(`${app}/`))).toBe(true);

  await rm(log, { force: true });

  expect(await kinds("https://gitlab.com/group/sub/app/-/issues/12")).toEqual([]);
  expect(await calls()).toEqual([]);

  await rm(log, { force: true });

  const issues = async (query: string) =>
    (await runPromise(gitlabAdapter.search(host, projects, query, "issue"))).items.map(
      ({ kind }) => kind,
    );

  expect(await issues("12")).toEqual(["issue"]);
  expect(await issues("log in")).toEqual(["issue"]);
  expect(await issues(`${web}/merge_requests/12`)).toEqual([]);
  expect((await calls()).some((endpoint) => endpoint.includes("merge_requests"))).toBe(false);

  expect(await kinds("log in & out")).toEqual(["issue", "pull-request"]);
  expect(await calls()).toContain(
    `${app}/issues?search=log%20in%20%26%20out&state=all&order_by=updated_at&sort=desc&per_page=20&with_labels_details=true`,
  );
});

const project = {
  id: 42,
  path_with_namespace: "group/sub/app",
  default_branch: "main",
  merge_method: "merge",
  squash_option: "default_off",
  permissions: { project_access: null, group_access: { access_level: 30 } },
};

const mergeRequest = {
  iid: 87,
  title: "Draft: Add login",
  description: "Adds **login**.",
  web_url: `${web}/merge_requests/87`,
  state: "opened",
  draft: true,
  author: { username: "grace" },
  created_at: "2026-10-01T09:00:00Z",
  updated_at: "2026-10-05T09:00:00Z",
  labels: ["bug"],
  assignees: [{ username: "ada" }],
  reviewers: [{ username: "linus" }],
  milestone: { title: "v1" },
  user_notes_count: 3,
  upvotes: 2,
  discussion_locked: true,
  source_project_id: 42,
  target_project_id: 42,
  target_branch: "main",
  source_branch: "feature/login",
  sha: "head2",
  has_conflicts: false,
  detailed_merge_status: "mergeable",
  changes_count: "1",
  diff_refs: { base_sha: "base", start_sha: "start", head_sha: "head2" },
  head_pipeline: { id: 9, project_id: 42, status: "running", web_url: `${web}/pipelines/9` },
};

const note = (id: number, body: string, extra: Record<string, Json> = {}) => ({
  id,
  body,
  author: { username: "linus" },
  created_at: `2026-10-02T09:00:${String(id).padStart(2, "0")}.000Z`,
  system: false,
  resolvable: false,
  ...extra,
});

const discussion = (id: string, ...notes: ReadonlyArray<ReturnType<typeof note>>) => ({
  id,
  notes,
});

const system = (id: number, body: string) =>
  discussion(`system-${id}`, note(id, body, { system: true }));

const position = {
  old_path: "src/old.ts",
  new_path: "src/login.ts",
  old_line: null,
  new_line: 7,
  head_sha: "head1",
};

const mergeRequestRoutes = {
  user: { username: "ada" },
  [app]: project,
  [`${app}/merge_requests/87`]: mergeRequest,
  [`${app}/merge_requests`]: [listed(87, "merge_requests", "opened", 11)],
  [`${app}/merge_requests/87/discussions`]: [
    discussion("plain", note(1, "Nice")),
    discussion(
      "abc",
      note(2, "Rename this", { resolvable: true, resolved: true, position }),
      note(3, "Done", { resolvable: true, resolved: true }),
    ),
    system(4, "approved this merge request"),
    system(5, "requested review from @linus and @bob"),
    system(6, "changed title from **{-Draft: -}Add login** to **Add {+a +}login**"),
    system(7, "added 2 commits\n\n<ul><li>abc - x</li></ul>"),
    system(8, "marked this merge request as **ready**"),
    system(9, "changed target branch from `main` to <code>next</code>"),
    system(10, "assigned to @ada and unassigned @bob"),
    system(11, "mentioned in issue #3"),
  ],
  [`${app}/merge_requests/87/resource_label_events`]: [
    {
      id: 1,
      user: { username: "ada" },
      created_at: "2026-10-01T10:00:00Z",
      action: "add",
      label: { name: "bug", color: "#d73a4a" },
    },
  ],
  [`${app}/merge_requests/87/commits`]: [
    { id: "head2", title: "Second", author_name: "Grace", created_at: "2026-10-02T00:00:00Z" },
    { id: "head1", title: "First", author_name: "Grace", created_at: "2026-10-01T00:00:00Z" },
  ],
  [`${app}/merge_requests/87/reviewers`]: [
    { user: { username: "linus" }, state: "reviewed" },
    { user: { username: "bob" }, state: "requested_changes" },
    { user: { username: "eve" }, state: "unreviewed" },
  ],
  [`${app}/merge_requests/87/approvals`]: {
    approvals_required: 2,
    approved_by: [{ user: { username: "linus" } }],
  },
  [`${app}/merge_requests/87/closes_issues`]: [
    listed(4, "issues", "opened", 11, "group/2048"),
    { id: "JIRA-1", title: "External" },
  ],
  "projects/42/pipelines/9/jobs": [
    { id: 13, name: "e2e", stage: "test", status: "running", duration: null },
    { id: 12, name: "unit", stage: "test", status: "success", duration: 61.6 },
    { id: 20, name: "lint", stage: "build", status: "success", duration: 3.2 },
    { id: 10, name: "compile", stage: "build", status: "success", duration: 9 },
  ],
  "POST graphql": {
    data: { project: { mergeRequest: { diffStatsSummary: { additions: 12, deletions: 4 } } } },
  },
};

test("a merge request shows its conversation, reviewers, approvals and pipeline", async () => {
  await serve(mergeRequestRoutes);

  const detail = await runPromise(gitlabAdapter.item(mergeRequestTarget));

  expect(detail).toMatchObject({
    ...mergeRequestTarget,
    state: "open",
    title: "Draft: Add login",
    labels: [{ name: "bug", color: "d73a4a" }],
    assignees: ["ada"],
    milestone: "v1",
    reactions: 2,
    comments: 3,
    viewer: { name: "ada", canWrite: true, canEdit: true, canComment: true },
    linked: [{ kind: "issue", repository: "group/2048", number: 4, state: "open" }],
    timelineTruncated: false,
    pullRequest: {
      state: "draft",
      additions: 12,
      review: "changes-requested",
      headRepository: "group/sub/app",
      commitCount: 2,
      approvals: { given: 1, required: 2 },
      pipeline: { id: "9", url: `${web}/pipelines/9` },
      reviewers: [
        { name: "linus", state: "approved" },
        { name: "bob", state: "changes-requested" },
        { name: "eve", state: "waiting" },
      ],
    },
  });

  expect(detail.pullRequest?.commits.map(({ title }) => title)).toEqual(["First", "Second"]);
  expect(
    detail.pullRequest?.checks.map(({ name, stage, seconds }) => [name, stage, seconds]),
  ).toEqual([
    ["compile", "build", 9],
    ["lint", "build", 3],
    ["unit", "test", 62],
    ["e2e", "test", undefined],
  ]);

  expect(detail.timeline.find(({ type }) => type === "thread")).toEqual({
    type: "thread",
    id: "abc",
    author: "linus",
    createdAt: "2026-10-02T09:00:02.000Z",
    path: "src/login.ts",
    line: 7,
    side: "new",
    diff: null,
    outdated: true,
    resolved: true,
    resolvable: true,
    comments: [
      expect.objectContaining({ id: "2", body: "Rename this" }),
      expect.objectContaining({ id: "3", body: "Done" }),
    ],
  });

  expect(
    detail.timeline.map((entry) =>
      Match.value(entry).pipe(
        Match.when({ type: "event" }, ({ event, detail: text }) => [event, text]),
        Match.when({ type: "review" }, ({ type, verdict }) => [type, verdict]),
        Match.orElse(({ type }) => [type]),
      ),
    ),
  ).toEqual([
    ["labeled", "bug"],
    ["comment"],
    ["thread"],
    ["review", "approved"],
    ["review-requested", "linus, bob"],
    ["renamed", "Add a login"],
    ["committed", "2 commits"],
    ["ready", null],
    ["note", "changed target branch from `main` to next"],
    ["assigned", "ada"],
    ["unassigned", "bob"],
    ["referenced", "issue #3"],
  ]);
});

test("an issue loads for a reader, keeping the last 100 entries of a long conversation", async () => {
  const issue = {
    iid: 4,
    title: "Crash",
    description: null,
    web_url: `${web}/issues/4`,
    state: "closed",
    author: { username: "grace" },
    created_at: "2026-10-01T09:00:00Z",
    updated_at: "2026-10-05T09:00:00Z",
    labels: [],
    assignees: [],
    milestone: null,
    discussion_locked: true,
  };

  await serve({
    user: { username: "ada" },
    [app]: { ...project, permissions: { project_access: null, group_access: null } },
    [`${app}/issues/4`]: issue,
    [`${app}/issues/4/discussions`]: Array.from({ length: 101 }, (_, index) =>
      discussion(
        `d${index}`,
        note(index, `Comment ${index}`, { created_at: new Date(index * 1000).toISOString() }),
      ),
    ),
    [`${app}/issues/4/resource_state_events`]: [
      {
        id: 1,
        user: { username: "grace" },
        created_at: "2026-10-05T09:00:00Z",
        state: "closed",
      },
    ],
    [`${app}/issues/4/closed_by`]: [listed(87, "merge_requests", "merged", 11)],
  });

  const detail = await runPromise(gitlabAdapter.item(issueTarget));

  expect(detail).toMatchObject({
    state: "closed",
    body: "",
    pullRequest: null,
    viewer: { canWrite: false, canEdit: false, canComment: false },
    linked: [{ kind: "pull-request", number: 87, state: "merged" }],
    timelineTruncated: true,
  });

  expect(detail.timeline).toHaveLength(100);
  expect(detail.timeline[0]).toMatchObject({ type: "comment", body: "Comment 2" });
  expect(detail.timeline.at(-1)).toMatchObject({ type: "event", event: "closed" });
});

test("changed files keep GitLab's hunks and count their lines", async () => {
  const file = {
    old_path: "a.sql",
    new_path: "a.sql",
    new_file: false,
    renamed_file: false,
    deleted_file: false,
    diff: "@@ -1,2 +1,2 @@\n--- old comment\n+new\n+er\n same\n",
  };

  await serve({
    [`${app}/merge_requests/87/diffs`]: [
      file,
      { ...file, new_path: "b.sql", renamed_file: true, diff: "", too_large: true },
    ],
  });

  expect(await runPromise(gitlabAdapter.files(mergeRequestTarget))).toEqual({
    truncated: false,
    files: [
      {
        path: "a.sql",
        originalPath: null,
        status: "modified",
        additions: 2,
        deletions: 1,
        patch: file.diff,
      },
      {
        path: "b.sql",
        originalPath: "a.sql",
        status: "renamed",
        additions: 0,
        deletions: 0,
        patch: null,
      },
    ],
  });
});

test("a job log is cleaned and cut to its end, and other links have none", async () => {
  const noise = Array.from({ length: 60 }, (_, index) => `line ${index}`).join("\n");

  await serve({
    [`${app}/jobs/5/trace`]: {
      raw: `${noise}\n\u001b[0Ksection_start:1560896352:run[collapsed=true]\r\u001b[0K\u001b[31mRunning tests\u001b[0m\n10%\r100%\r\n2026-10-01T09:00:00.123456Z 01E boom\nsection_end:1560896353:run\r\u001b[0K\n`,
    },
  });

  const lines = (
    await runPromise(gitlabAdapter.checkLog(mergeRequestTarget, `${web}/jobs/5`))
  )?.split("\n");

  expect(lines).toHaveLength(40);
  expect(lines?.slice(-4)).toEqual(["line 59", "Running tests", "100%", "boom"]);

  for (const url of [`https://ci.example.com/group/sub/app/-/jobs/5`, `${web}/pipelines/5`, "x"])
    expect(await runPromise(gitlabAdapter.checkLog(mergeRequestTarget, url))).toBeNull();
});

const comment = { path: "src/new.ts", originalPath: "src/old.ts", body: "Hm" } as const;

test("a review posts line comments at their positions, then the note, then the approval", async () => {
  await serve({
    [`${app}/merge_requests/87`]: mergeRequest,
    [`POST ${app}/merge_requests/87/discussions`]: {},
    [`POST ${app}/merge_requests/87/notes`]: {},
    [`POST ${app}/merge_requests/87/approve`]: {},
  });

  await runPromise(
    gitlabAdapter.act(mergeRequestTarget, {
      type: "review",
      verdict: "approve",
      body: "Looks good",
      headCommit: "head2",
      comments: [
        { ...comment, side: "new", line: 5, otherLine: null },
        { ...comment, side: "old", line: 3, otherLine: null },
        { ...comment, side: "new", line: 9, otherLine: 8 },
      ],
    }),
  );

  const shared = {
    base_sha: "base",
    start_sha: "start",
    head_sha: "head2",
    position_type: "text",
    old_path: "src/old.ts",
    new_path: "src/new.ts",
  };

  expect((await writes()).map(({ body }) => body)).toEqual([
    { body: "Hm", position: { ...shared, new_line: 5 } },
    { body: "Hm", position: { ...shared, old_line: 3 } },
    { body: "Hm", position: { ...shared, new_line: 9, old_line: 8 } },
    { body: "Looks good" },
    { sha: "head2" },
  ]);

  const inputs = (await invocations()).flatMap((args) =>
    args.includes("--input") ? [args[args.indexOf("--input") + 1] ?? ""] : [],
  );

  expect(inputs).toHaveLength(5);
  expect(inputs.filter((file) => existsSync(file))).toEqual([]);
});

test("requesting changes uses GitLab's quick action, and a partly sent review says so", async () => {
  await serve({
    [`${app}/merge_requests/87`]: mergeRequest,
    [`POST ${app}/merge_requests/87/discussions`]: {},
    [`POST ${app}/merge_requests/87/notes`]: {
      queue: [{}, { status: 400, error: { message: "Note is invalid" } }],
    },
  });

  const review = { type: "review", verdict: "request-changes", headCommit: "head2" } as const;

  await runPromise(
    gitlabAdapter.act(mergeRequestTarget, { ...review, body: "Fix it", comments: [] }),
  );

  expect((await writes())[0]?.body).toEqual({ body: "Fix it\n\n/request_changes" });

  await expect(
    runPromise(
      gitlabAdapter.act(mergeRequestTarget, {
        ...review,
        body: "",
        comments: [{ ...comment, side: "new", line: 5, otherLine: null }],
      }),
    ),
  ).rejects.toThrow(
    "Only the first 1 of 2 parts of this review reached GitLab. GitLab couldn't send the rest of your review: Note is invalid",
  );
});

test("reviews and merges refuse a merge request that moved, and empty text is never sent", async () => {
  await serve({ [app]: project, [`${app}/merge_requests/87`]: mergeRequest });
  const act = (action: Parameters<typeof gitlabAdapter.act>[1]) =>
    runPromise(gitlabAdapter.act(mergeRequestTarget, action));

  const review = { type: "review", verdict: "comment", comments: [] } as const;

  await expect(act({ type: "merge", headCommit: "head1", method: "merge" })).rejects.toThrow(
    "New commits reached !87 since you loaded it. Refresh and review them, then merge.",
  );

  await expect(act({ ...review, body: "Hi", headCommit: "head1" })).rejects.toThrow(
    "New commits reached !87",
  );

  await expect(act({ ...review, body: " ", headCommit: "head2" })).rejects.toThrow(
    "Write a comment",
  );

  await expect(act({ type: "comment", body: "  " })).rejects.toThrow("Write a comment first.");
  await expect(act({ type: "edit", title: " ", body: "" })).rejects.toThrow("Write a title first.");
  expect((await invocations()).filter((args) => args.includes("POST"))).toEqual([]);
  expect((await invocations()).filter((args) => args.includes("PUT"))).toEqual([]);
});

test("editing people, labels, milestone and draft state sends what GitLab expects", async () => {
  await serve({
    "users?username=ada": [{ id: 5, username: "ada" }],
    [`${app}/milestones`]: [{ id: 8, title: "v1" }],
    [`${app}/merge_requests/87`]: { ...mergeRequest, title: "Draft: WIP: Add login" },
    [`PUT ${app}/merge_requests/87`]: {},
  });

  for (const action of [
    { type: "set-assignees", assignees: ["ada"] },
    { type: "set-reviewers", reviewers: [] },
    { type: "set-labels", labels: [] },
    { type: "set-milestone", milestone: "v1" },
    { type: "set-milestone", milestone: null },
    { type: "mark-ready" },
    { type: "set-open", open: false },
  ] as const)
    await runPromise(gitlabAdapter.act(mergeRequestTarget, action));

  expect((await writes()).map(({ body }) => body)).toEqual([
    { assignee_ids: [5] },
    { reviewer_ids: [0] },
    { labels: "" },
    { milestone_id: 8 },
    { milestone_id: 0 },
    { title: "Add login" },
    { state_event: "close" },
  ]);
});

const command: OpenPullRequestCommand = {
  type: "open-pull-request",
  repository,
  base: "main",
  head: "feature/login",
  title: "Add login",
  body: "Body",
  draft: true,
  reviewers: ["ada", "bob"],
  assignees: [],
  labels: ["bug"],
  milestone: null,
};

test("opening a merge request goes ahead without a reviewer GitLab can't find", async () => {
  await serve({
    "users?username=ada": [{ id: 5, username: "ada" }],
    "users?username=bob": [],
    [`POST ${app}/merge_requests`]: {
      iid: 90,
      web_url: `${web}/merge_requests/90`,
      reviewers: [{ username: "ada" }],
    },
  });

  expect(await runPromise(gitlabAdapter.open(command))).toEqual({
    number: 90,
    url: `${web}/merge_requests/90`,
    problems: ["Couldn't request a review from bob."],
  });

  expect((await writes())[0]?.body).toEqual({
    source_branch: "feature/login",
    target_branch: "main",
    title: "Draft: Add login",
    description: "Body",
    reviewer_ids: [5],
    labels: "bug",
  });
});

test("opening a merge request falls back to a plain one when GitLab rejects its extras", async () => {
  await serve({
    [`POST ${app}/merge_requests`]: {
      queue: [{ status: 400, error: { message: "labels is invalid" } }, { iid: 90 }],
    },
    [`PUT ${app}/merge_requests/90`]: { status: 400, error: { message: "labels is invalid" } },
  });

  expect(await runPromise(gitlabAdapter.open({ ...command, reviewers: [] }))).toEqual({
    number: 90,
    url: null,
    problems: ["Couldn't add the labels."],
  });
});

test("choices start with the default branch and use the project's default template", async () => {
  await serve({
    [app]: project,
    [`${app}/repository/branches`]: [{ name: "release" }, { name: "main" }],
    [`${app}/labels`]: [{ name: "bug", color: "#d73a4a" }],
    [`${app}/members/all`]: [
      { username: "ada", state: "active" },
      { username: "old", state: "blocked" },
    ],
    [`${app}/templates/merge_requests`]: [{ key: "default", name: "default" }],
    [`${app}/templates/merge_requests/default`]: { name: "default", content: "## What" },
  });

  expect(await runPromise(gitlabAdapter.choices(repository))).toEqual({
    defaultBranch: "main",
    branches: ["main", "release"],
    labels: [{ name: "bug", color: "d73a4a" }],
    people: ["ada"],
    milestones: [],
    template: "## What",
  });
});

test("failures tell a missing permission, item and sign-in apart", async () => {
  const failing = async () =>
    gitlabAdapter.failure(
      await runPromise(gitlabAdapter.act(issueTarget, { type: "comment", body: "Hi" })).then(
        () => undefined,
        (cause: unknown) => cause,
      ),
      host,
      "post this comment",
    );

  await serve({
    [`POST ${app}/issues/4/notes`]: { status: 403, error: { message: "403 Forbidden" } },
  });

  expect(await failing()).toBe("You don't have permission on GitLab to post this comment.");

  await serve({});

  expect(await failing()).toBe("GitLab can't find this with your glab sign-in. Check your access.");

  await serve({}, "sign-in");

  expect(await failing()).toBe(
    `Sign in with glab auth login --hostname ${host} to post this comment.`,
  );
});
