/// <reference types="bun-types" />

import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { type Project, type Repository, type Mission } from "@chef/domain";
import { Schema } from "effect";

import { forgeItems } from "../src/forge/items";
import {
  createPullRequest,
  mergePullRequest,
  pullRequestBranches,
  updatePullRequest,
} from "../src/forge/pull-request-actions";
import { missionPullRequests } from "../src/forge/pull-requests";
import { setOperationOverrides } from "../src/plugins/operations";

const fixture = fileURLToPath(new URL("./fixtures/fake-glab.mjs", import.meta.url));
const saved = { ...process.env };
const signal = new AbortController().signal;
const host = "gitlab.example.org";
const repositoryId = "00000000-0000-4000-8000-000000000001";
const projectId = "00000000-0000-4000-8000-000000000002";
let directory: string;
let workspace: string;
let routes: string;
let log: string;
let bin: string;
let gitOnly: string;
let remote: string;

const repository: Repository = {
  id: repositoryId,
  name: "app",
  repositoryPath: "",
  remoteUrl: `git@${host}:group/sub/app.git`,
  provider: "gitlab",
  owner: "group/sub",
  avatarUrl: null,
  baseBranch: null,
};

const mission = (): Mission => ({
  id: "00000000-0000-4000-8000-000000000003",
  projectId,
  harnessId: null,
  agentAccountId: null,
  model: null,
  effort: null,
  approvalMode: "ask",
  name: "Login",
  mode: "checkout",
  workspaces: [{ repositoryId, workspacePath: workspace, branch: "feature/login" }],
  lastActivityAt: new Date(0).toISOString(),
  lastReadAt: null,
  archivedAt: null,
  parentMissionId: null,
  ownerBotId: null,
  startedFrom: null,
});

const project = (remoteUrl: string, provider: Repository["provider"]): Project => ({
  id: projectId,
  name: "Product",
  image: null,
  archivedAt: null,
  repositories: [{ ...repository, remoteUrl, provider }],
});

const inbox = (projects: ReadonlyArray<Project>) =>
  forgeItems({
    snapshot: async () => ({ projects, missions: [] }),
    forgeItemMissions: async () => [],
  });

type Json =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };

const GlabCall = Schema.fromJsonString(Schema.Array(Schema.String));

async function serve(mode: "ok" | "sign-in", entries: Record<string, Json> = {}) {
  await writeFile(routes, JSON.stringify({ mode, routes: entries }));
}

const invocations = async () =>
  (await readFile(log, "utf8").catch(() => ""))
    .split("\n")
    .filter(Boolean)
    .map((line) => Schema.decodeUnknownSync(GlabCall)(line));

const calls = async () => (await invocations()).map((args) => args.at(-1));

const paginated = async () =>
  (await invocations()).filter((args) => args.includes("--paginate")).map((args) => args.at(-1));

const gitlabProject = { id: 42, path_with_namespace: "group/sub/app", default_branch: "main" };

const mergeRequest = {
  iid: 87,
  title: "Add login",
  description: "Adds **login**.",
  web_url: `https://${host}/group/sub/app/-/merge_requests/87`,
  state: "opened",
  draft: false,
  target_project_id: 42,
  target_branch: "main",
  source_branch: "feature/login",
  sha: "abc123",
  has_conflicts: false,
  detailed_merge_status: "mergeable",
  changes_count: "3",
  head_pipeline: {
    id: 9,
    project_id: 42,
    status: "running",
    web_url: `https://${host}/group/sub/app/-/pipelines/9`,
  },
};

beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "chef-glab-"));
  bin = path.join(directory, "bin");
  gitOnly = path.join(directory, "git-only");
  workspace = path.join(directory, "app");
  routes = path.join(directory, "routes.json");
  log = path.join(directory, "glab.log");
  remote = path.join(directory, "remote.git");

  await mkdir(bin);
  await mkdir(gitOnly);
  await copyFile(fixture, path.join(bin, "glab"));
  await chmod(path.join(bin, "glab"), 0o755);
  await symlink(
    execFileSync("which", ["git"], { encoding: "utf8" }).trim(),
    path.join(gitOnly, "git"),
  );

  const git = (...args: string[]) => execFileSync("git", ["-C", workspace, ...args]);

  execFileSync("git", ["init", "--initial-branch=main", workspace]);
  git(
    "-c",
    "user.name=Ada",
    "-c",
    "user.email=ada@example.org",
    "commit",
    "--allow-empty",
    "-m",
    "init",
  );

  git("checkout", "-b", "feature/login");
  git("remote", "add", "origin", repository.remoteUrl ?? "");
  execFileSync("git", ["init", "--bare", "--initial-branch=main", remote]);
  git("config", `url.${remote}.pushInsteadOf`, repository.remoteUrl ?? "");

  process.env.FAKE_GLAB_ROUTES = routes;
  process.env.FAKE_GLAB_LOG = log;
});

beforeEach(async () => {
  setOperationOverrides(new Map());

  process.env.PATH = `${bin}${path.delimiter}${saved.PATH ?? ""}`;
  await rm(log, { force: true });
});

afterAll(async () => {
  process.env = saved;
  await rm(directory, { recursive: true, force: true });
});

test("a Mission branch on a self-hosted GitLab subgroup finds its open merge request with pipeline jobs", async () => {
  await serve("ok", {
    [`${host} projects/group%2Fsub%2Fapp`]: gitlabProject,
    [`${host} projects/42/merge_requests`]: [
      { iid: 80, state: "closed", source_project_id: 42 },
      { iid: 87, state: "opened", source_project_id: 42 },
    ],
    [`${host} projects/42/merge_requests/87`]: mergeRequest,
    [`${host} projects/42/pipelines/9/jobs`]: [
      { name: "lint", status: "success", web_url: `https://${host}/jobs/1` },
      { name: "test", status: "failed", web_url: `https://${host}/jobs/2` },
      { name: "flaky", status: "failed", allow_failure: true, web_url: null },
      { name: "deploy", status: "manual" },
      { name: "e2e", status: "running" },
    ],
    [`${host} POST graphql`]: {
      data: { project: { mergeRequest: { diffStatsSummary: { additions: 12, deletions: 4 } } } },
    },
  });

  const [result] = await missionPullRequests(mission(), [repository], signal);

  expect(result).toEqual({
    repositoryId,
    provider: "gitlab",
    branch: "feature/login",
    changed: false,
    result: {
      status: "found",
      pullRequest: {
        number: 87,
        title: "Add login",
        body: "Adds **login**.",
        url: mergeRequest.web_url,
        state: "open",
        baseRepository: "group/sub/app",
        baseBranch: "main",
        headBranch: "feature/login",
        headCommit: "abc123",
        mergeable: "mergeable",
        mergeState: "clean",
        mergeMethods: [],
        additions: 12,
        deletions: 4,
        changedFiles: 3,
        checks: [
          { name: "lint", state: "success", url: `https://${host}/jobs/1` },
          { name: "test", state: "failure", url: `https://${host}/jobs/2` },
          { name: "flaky", state: "skipped", url: null },
          { name: "deploy", state: "skipped", url: null },
          { name: "e2e", state: "pending", url: null },
        ],
        review: null,
      },
    },
  });

  expect(await paginated()).toEqual([
    "projects/42/merge_requests?source_branch=feature%2Flogin&state=all&order_by=created_at&sort=desc&per_page=100",
    "projects/42/pipelines/9/jobs?per_page=100",
  ]);

  expect(
    (await invocations())
      .find((args) => args.at(-1) === "graphql")
      ?.filter((arg) => !arg.startsWith("query=")),
  ).toEqual([
    "api",
    "--hostname",
    host,
    "--method",
    "POST",
    "--raw-field",
    "--raw-field",
    "path=group/sub/app",
    "--raw-field",
    "iid=87",
    "graphql",
  ]);
});

test("a merge request whose jobs and line stats can't load falls back to one pipeline check and no line counts", async () => {
  await serve("ok", {
    [`${host} projects/group%2Fsub%2Fapp`]: gitlabProject,
    [`${host} projects/42/merge_requests`]: [{ iid: 87, state: "merged", source_project_id: 42 }],
    [`${host} projects/42/merge_requests/87`]: { ...mergeRequest, state: "merged" },
  });

  const [result] = await missionPullRequests(mission(), [repository], signal);

  expect(result?.result).toMatchObject({
    status: "found",
    pullRequest: {
      state: "merged",
      additions: 0,
      deletions: 0,
      changedFiles: 3,
      checks: [{ name: "pipeline", state: "pending", url: mergeRequest.head_pipeline.web_url }],
    },
  });
});

test("a fork's branch without a merge request targets the parent project's default branch", async () => {
  await serve("ok", {
    [`${host} projects/group%2Fsub%2Fapp`]: {
      ...gitlabProject,
      forked_from_project: { id: 7, path_with_namespace: "upstream/app", default_branch: "trunk" },
    },
    [`${host} projects/7`]: { id: 7, path_with_namespace: "upstream/app", default_branch: "trunk" },
    [`${host} projects/7/merge_requests`]: [{ iid: 3, state: "opened", source_project_id: 99 }],
  });

  const [result] = await missionPullRequests(mission(), [repository], signal);

  expect(result?.result).toEqual({
    status: "none",
    head: { repository: "group/sub/app", branch: "feature/login" },
    base: { repository: "upstream/app", branch: "trunk" },
  });
});

test("glab sign-in and missing CLI failures explain how to fix them", async () => {
  await serve("sign-in");

  expect((await missionPullRequests(mission(), [repository], signal))[0]?.result).toEqual({
    status: "unavailable",
    reason: "sign-in",
    message: `Sign in with glab auth login --hostname ${host} to see merge requests.`,
  });

  process.env.PATH = gitOnly;

  expect((await missionPullRequests(mission(), [repository], signal))[0]?.result).toEqual({
    status: "unavailable",
    reason: "missing-cli",
    message: "Install GitLab CLI (glab) to see merge requests.",
  });
});

const mergeableProject = { ...gitlabProject, merge_method: "merge", squash_option: "default_off" };

const branchRoutes = {
  [`${host} projects/group%2Fsub%2Fapp`]: mergeableProject,
  [`${host} projects/42/merge_requests`]: [{ iid: 87, state: "opened", source_project_id: 42 }],
  [`${host} projects/42/merge_requests/87`]: { ...mergeRequest, head_pipeline: null },
};

const glabWrites = async () =>
  (await invocations())
    .filter((args) => (args.includes("POST") || args.includes("PUT")) && args.at(-1) !== "graphql")
    .map((args) => args.slice(args.indexOf("--method") + 1));

test("creating a GitLab merge request pushes the branch and opens it on the project", async () => {
  await serve("ok", {
    [`${host} projects/group%2Fsub%2Fapp`]: mergeableProject,
    [`${host} POST projects/42/merge_requests`]: {
      ...mergeRequest,
      title: "Add login",
      description: "Body",
      detailed_merge_status: "checking",
      head_pipeline: null,
    },
  });

  const created = await createPullRequest(
    mission(),
    [repository],
    { repositoryId, title: "  Add login ", body: "Body" },
    signal,
  );

  expect(created).toMatchObject({
    number: 87,
    title: "Add login",
    body: "Body",
    url: mergeRequest.web_url,
    state: "open",
    baseRepository: "group/sub/app",
    baseBranch: "main",
    headBranch: "feature/login",
    mergeable: "unknown",
    mergeMethods: ["squash", "merge"],
    checks: [],
  });

  expect(await glabWrites()).toEqual([
    [
      "POST",
      "--raw-field",
      "source_branch=feature/login",
      "--raw-field",
      "target_branch=main",
      "--raw-field",
      "title=Add login",
      "--raw-field",
      "description=Body",
      "projects/42/merge_requests",
    ],
  ]);

  expect(
    execFileSync("git", ["-C", remote, "rev-parse", "refs/heads/feature/login"], {
      encoding: "utf8",
    }).trim(),
  ).toBe(execFileSync("git", ["-C", workspace, "rev-parse", "HEAD"], { encoding: "utf8" }).trim());
});

test("an override changes a mission's merge request, and refuses one before anything is pushed", async () => {
  await serve("ok", {
    [`${host} projects/group%2Fsub%2Fapp`]: mergeableProject,
    [`${host} POST projects/42/merge_requests`]: { ...mergeRequest, head_pipeline: null },
  });

  const seen: unknown[] = [];

  setOperationOverrides(
    new Map([
      [
        "pull-request.open",
        async (input, next) => {
          seen.push(input);

          if (Object(input).title === "Burn") throw new Error("Nothing burns here");

          seen.push(await next({ ...Object(input), title: "feat: Add login" }));
        },
      ],
    ]),
  );

  const create = (title: string) =>
    createPullRequest(mission(), [repository], { repositoryId, title, body: "Body" }, signal);

  await expect(create("Burn")).rejects.toThrow("Nothing burns here");
  expect(await glabWrites()).toEqual([]);

  expect(await create("Add login")).toMatchObject({ number: 87 });
  expect((await glabWrites())[0]).toContain("title=feat: Add login");

  expect(seen.slice(1)).toEqual([
    { from: "mission", missionId: mission().id, repositoryId, title: "Add login", body: "Body" },
    { number: 87, url: mergeRequest.web_url },
  ]);
});

test("a fork's merge request is created from the fork into the parent project", async () => {
  await serve("ok", {
    [`${host} projects/group%2Fsub%2Fapp`]: {
      ...gitlabProject,
      forked_from_project: { id: 7, path_with_namespace: "upstream/app", default_branch: "trunk" },
    },
    [`${host} projects/7`]: {
      id: 7,
      path_with_namespace: "upstream/app",
      default_branch: "trunk",
      merge_method: "ff",
      squash_option: "never",
    },
    [`${host} POST projects/42/merge_requests`]: {
      ...mergeRequest,
      target_project_id: 7,
      target_branch: "trunk",
      head_pipeline: null,
    },
  });

  const created = await createPullRequest(
    mission(),
    [repository],
    { repositoryId, title: "Add login", body: "" },
    signal,
  );

  expect(created).toMatchObject({
    baseRepository: "upstream/app",
    baseBranch: "trunk",
    mergeMethods: ["rebase"],
  });

  expect((await glabWrites())[0]).toEqual(
    expect.arrayContaining(["target_branch=trunk", "target_project_id=7"]),
  );
});

test("GitLab create failures name glab and GitLab's reason", async () => {
  await serve("ok", {
    [`${host} projects/group%2Fsub%2Fapp`]: mergeableProject,
    [`${host} POST projects/42/merge_requests`]: {
      status: 409,
      error: { message: ["Another open merge request already exists for this source branch: !87"] },
    },
  });

  await expect(
    createPullRequest(
      mission(),
      [repository],
      { repositoryId, title: "Add login", body: "" },
      signal,
    ),
  ).rejects.toThrow("A merge request already exists for this branch. Refresh to see it.");

  await serve("sign-in");

  await expect(
    createPullRequest(
      mission(),
      [repository],
      { repositoryId, title: "Add login", body: "" },
      signal,
    ),
  ).rejects.toThrow(`Sign in with glab auth login --hostname ${host} to create merge requests.`);
});

test("Chef won't open a merge request from the project's base branch", async () => {
  await serve("ok", { [`${host} projects/group%2Fsub%2Fapp`]: mergeableProject });

  await expect(
    createPullRequest(
      mission(),
      [{ ...repository, baseBranch: "feature/login" }],
      { repositoryId, title: "Add login", body: "" },
      signal,
    ),
  ).rejects.toThrow(
    "feature/login is published to group/sub/app's base branch feature/login. Create a separate branch for this work, then create its merge request.",
  );

  expect(await glabWrites()).toEqual([]);
});

test("editing a GitLab merge request saves its title, description and target branch", async () => {
  await serve("ok", {
    ...branchRoutes,
    [`${host} PUT projects/42/merge_requests/87`]: {
      ...mergeRequest,
      title: "Login v2",
      description: "New body",
      target_branch: "release",
      head_pipeline: null,
    },
  });

  const updated = await updatePullRequest(
    mission(),
    [repository],
    { repositoryId, number: 87, title: "Login v2", body: "New body", base: "release" },
    signal,
  );

  expect(updated).toMatchObject({ title: "Login v2", body: "New body", baseBranch: "release" });
  expect(await glabWrites()).toEqual([
    [
      "PUT",
      "--raw-field",
      "title=Login v2",
      "--raw-field",
      "description=New body",
      "--raw-field",
      "target_branch=release",
      "projects/42/merge_requests/87",
    ],
  ]);

  await expect(
    updatePullRequest(
      mission(),
      [repository],
      { repositoryId, number: 12, title: "Login v2", body: "", base: "main" },
      signal,
    ),
  ).rejects.toThrow(
    "Merge request !12 no longer belongs to this branch. Refresh to see its current merge request.",
  );
});

test("merging a GitLab merge request pins the reviewed commit and squashes on request", async () => {
  await serve("ok", {
    ...branchRoutes,
    [`${host} PUT projects/42/merge_requests/87/merge`]: {
      ...mergeRequest,
      state: "merged",
      head_pipeline: null,
    },
  });

  const merged = await mergePullRequest(
    mission(),
    [repository],
    { repositoryId, number: 87, headCommit: "abc123", method: "squash" },
    signal,
  );

  expect(merged).toMatchObject({ number: 87, state: "merged" });
  expect(await glabWrites()).toEqual([
    [
      "PUT",
      "--raw-field",
      "sha=abc123",
      "--raw-field",
      "squash=true",
      "projects/42/merge_requests/87/merge",
    ],
  ]);
});

test("GitLab merges refuse new commits and methods the project doesn't allow", async () => {
  await serve("ok", branchRoutes);

  await expect(
    mergePullRequest(
      mission(),
      [repository],
      { repositoryId, number: 87, headCommit: "old999", method: "merge" },
      signal,
    ),
  ).rejects.toThrow(
    "New commits reached !87 since you loaded it. Refresh and review them, then merge.",
  );

  await expect(
    mergePullRequest(
      mission(),
      [repository],
      { repositoryId, number: 87, headCommit: "abc123", method: "rebase" },
      signal,
    ),
  ).rejects.toThrow("group/sub/app doesn't allow rebase merges. Choose another merge method.");

  expect(await glabWrites()).toEqual([]);
});

test("a GitLab merge request's target branch choices come from every page of project branches", async () => {
  await serve("ok", {
    ...branchRoutes,
    [`${host} projects/42/repository/branches`]: [
      { name: "release" },
      { name: "main" },
      { name: "feature/login" },
    ],
  });

  expect(
    await pullRequestBranches(mission(), [repository], { repositoryId, number: 87 }, signal),
  ).toEqual(["main", "release"]);

  expect(await paginated()).toContain("projects/42/repository/branches?per_page=100");
});

const item = (iid: number, kind: "merge_requests" | "issues", title: string) => ({
  iid,
  title,
  description: null,
  web_url: `https://${host}/group/sub/app/-/${kind}/${iid}`,
  created_at: "2026-10-01T09:00:00Z",
  updated_at: `2026-10-${10 + iid}T09:00:00Z`,
  author: { username: "grace" },
  references: { full: `group/sub/app${kind === "issues" ? "#" : "!"}${iid}` },
  labels: [{ name: "bug", color: "#d73a4a" }],
  user_notes_count: 2,
  draft: false,
  source_branch: "feature/login",
});

test("the inbox lists GitLab merge requests and issues with their provider", async () => {
  const other = { ...item(5, "merge_requests", "Elsewhere"), references: { full: "else/where!5" } };

  await serve("ok", {
    [`${host} user`]: { username: "ada" },
    [`${host} merge_requests?scope=all&reviewer_username=ada&state=opened&order_by=updated_at&sort=desc&per_page=100&with_labels_details=true`]:
      [item(8, "merge_requests", "Review me"), other],
    [`${host} merge_requests?scope=assigned_to_me&state=opened&order_by=updated_at&sort=desc&per_page=100&with_labels_details=true`]:
      [item(8, "merge_requests", "Review me")],
    [`${host} merge_requests?scope=created_by_me&state=opened&order_by=updated_at&sort=desc&per_page=100&with_labels_details=true`]:
      [],
    [`${host} issues?scope=assigned_to_me&state=opened&order_by=updated_at&sort=desc&per_page=100&with_labels_details=true`]:
      [item(4, "issues", "Crash")],
    [`${host} issues?scope=created_by_me&state=opened&order_by=updated_at&sort=desc&per_page=100&with_labels_details=true`]:
      [],
  });

  const result = await inbox([project(`https://${host}/group/sub/app.git`, null)]);

  expect((await paginated()).sort()).toEqual(
    (await calls()).filter((endpoint) => endpoint !== "user").sort(),
  );

  expect(result.problems).toEqual([]);
  expect(result.repositories).toBe(1);
  expect(result.items).toEqual([
    {
      kind: "pull-request",
      provider: "gitlab",
      hostname: host,
      repository: "group/sub/app",
      projectId,
      number: 8,
      state: "open",
      conflicting: false,
      title: "Review me",
      body: "",
      url: `https://${host}/group/sub/app/-/merge_requests/8`,
      author: "grace",
      draft: false,
      labels: [{ name: "bug", color: "d73a4a" }],
      comments: 2,
      createdAt: "2026-10-01T09:00:00Z",
      updatedAt: "2026-10-18T09:00:00Z",
      branch: "feature/login",
      checks: null,
      review: null,
      missionIds: [],
      relations: ["review-requested", "assigned"],
    },
    expect.objectContaining({
      kind: "issue",
      provider: "gitlab",
      number: 4,
      branch: null,
      relations: ["assigned"],
    }),
  ]);
});

test("the inbox reports glab sign-in and missing CLI per GitLab host", async () => {
  await serve("sign-in");

  expect((await inbox([project(`git@${host}:group/sub/app.git`, "gitlab")])).problems).toEqual([
    {
      hostname: host,
      reason: "sign-in",
      message: `Sign in with glab auth login --hostname ${host} to see your merge requests and issues.`,
    },
  ]);

  process.env.PATH = gitOnly;

  expect((await inbox([project(`git@${host}:group/sub/app.git`, "gitlab")])).problems).toEqual([
    {
      hostname: host,
      reason: "missing-cli",
      message: "Install GitLab CLI (glab) to see your merge requests and issues.",
    },
  ]);
});

test("paginated GitLab lists survive multiple glab pages via ndjson", async () => {
  const branches = Array.from({ length: 250 }, (_, index) => ({
    name: index === 0 ? "main" : `branch-${String(index).padStart(3, "0")}`,
  }));

  await serve("ok", {
    ...branchRoutes,
    [`${host} projects/42/repository/branches`]: branches,
  });

  const names = await pullRequestBranches(
    mission(),
    [repository],
    { repositoryId, number: 87 },
    signal,
  );

  expect(names[0]).toBe("main");
  expect(names).toHaveLength(250);
  expect(names).toContain("branch-249");

  const pageCalls = (await invocations()).filter((args) => args.includes("--paginate"));

  expect(
    pageCalls.some(
      (args) =>
        args.includes("--output") &&
        args.includes("ndjson") &&
        args.at(-1) === "projects/42/repository/branches?per_page=100",
    ),
  ).toBe(true);
});

test("merging waits while GitLab detailed_merge_status is still checking", async () => {
  const checking = { ...mergeRequest, detailed_merge_status: "checking", head_pipeline: null };
  const ready = { ...mergeRequest, detailed_merge_status: "mergeable", head_pipeline: null };

  await serve("ok", {
    [`${host} projects/group%2Fsub%2Fapp`]: mergeableProject,
    [`${host} projects/42/merge_requests`]: [{ iid: 87, state: "opened", source_project_id: 42 }],
    [`${host} projects/42/merge_requests/87`]: {
      queue: [checking, checking, ready],
    },
    [`${host} PUT projects/42/merge_requests/87/merge`]: {
      ...mergeRequest,
      state: "merged",
      head_pipeline: null,
    },
  });

  const merged = await mergePullRequest(
    mission(),
    [repository],
    { repositoryId, number: 87, headCommit: "abc123", method: "squash" },
    signal,
  );

  expect(merged).toMatchObject({ number: 87, state: "merged" });
  expect(await glabWrites()).toEqual([
    [
      "PUT",
      "--raw-field",
      "sha=abc123",
      "--raw-field",
      "squash=true",
      "projects/42/merge_requests/87/merge",
    ],
  ]);
});

test("creating a merge request keeps an http:// self-hosted web_url", async () => {
  const httpUrl = `http://127.0.0.1:8929/group/sub/app/-/merge_requests/87`;

  await serve("ok", {
    [`${host} projects/group%2Fsub%2Fapp`]: mergeableProject,
    [`${host} POST projects/42/merge_requests`]: {
      ...mergeRequest,
      web_url: httpUrl,
      head_pipeline: null,
    },
  });

  const created = await createPullRequest(
    mission(),
    [repository],
    { repositoryId, title: "Add login", body: "" },
    signal,
  );

  expect(created.url).toBe(httpUrl);
});
