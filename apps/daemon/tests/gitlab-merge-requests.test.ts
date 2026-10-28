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

import { defaultThreadLayout, type Project, type Repository, type Thread } from "@chef/domain";
import { Schema } from "effect";

import { forgeItems } from "../src/forge-items";
import { createPullRequest, threadPullRequests } from "../src/pull-requests";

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

const thread = (): Thread => ({
  id: "00000000-0000-4000-8000-000000000003",
  projectId,
  harnessId: null,
  agentAccountId: null,
  model: null,
  effort: null,
  fastMode: false,
  approvalMode: "ask",
  planMode: false,
  name: "Login",
  mode: "checkout",
  workspaces: [{ repositoryId, workspacePath: workspace, branch: "feature/login" }],
  layout: defaultThreadLayout,
  lastActivityAt: new Date(0).toISOString(),
  lastReadAt: null,
  archivedAt: null,
});

const project = (remoteUrl: string, provider: Repository["provider"]): Project => ({
  id: projectId,
  name: "Product",
  image: null,
  archivedAt: null,
  repositories: [{ ...repository, remoteUrl, provider }],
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

const calls = async () =>
  (await readFile(log, "utf8").catch(() => ""))
    .split("\n")
    .filter(Boolean)
    .map((line) => Schema.decodeUnknownSync(GlabCall)(line).at(-1));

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

  process.env.FAKE_GLAB_ROUTES = routes;
  process.env.FAKE_GLAB_LOG = log;
});

beforeEach(async () => {
  process.env.PATH = `${bin}${path.delimiter}${saved.PATH ?? ""}`;
  await rm(log, { force: true });
});

afterAll(async () => {
  process.env = saved;
  await rm(directory, { recursive: true, force: true });
});

test("a Thread branch on a self-hosted GitLab subgroup finds its open merge request with pipeline jobs", async () => {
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
  });

  const [result] = await threadPullRequests(thread(), [repository], signal);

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
        additions: 0,
        deletions: 0,
        changedFiles: 3,
        checks: [
          { name: "lint", state: "success", url: `https://${host}/jobs/1` },
          { name: "test", state: "failure", url: `https://${host}/jobs/2` },
          { name: "flaky", state: "skipped", url: null },
          { name: "deploy", state: "skipped", url: null },
          { name: "e2e", state: "pending", url: null },
        ],
      },
    },
  });

  expect(await calls()).toContain(
    "projects/42/merge_requests?source_branch=feature%2Flogin&state=all&order_by=created_at&sort=desc&per_page=100",
  );
});

test("a merge request whose jobs can't load falls back to one pipeline check", async () => {
  await serve("ok", {
    [`${host} projects/group%2Fsub%2Fapp`]: gitlabProject,
    [`${host} projects/42/merge_requests`]: [{ iid: 87, state: "merged", source_project_id: 42 }],
    [`${host} projects/42/merge_requests/87`]: { ...mergeRequest, state: "merged" },
  });

  const [result] = await threadPullRequests(thread(), [repository], signal);

  expect(result?.result).toMatchObject({
    status: "found",
    pullRequest: {
      state: "merged",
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
    [`${host} projects/7/merge_requests`]: [{ iid: 3, state: "opened", source_project_id: 99 }],
  });

  const [result] = await threadPullRequests(thread(), [repository], signal);

  expect(result?.result).toEqual({
    status: "none",
    head: { repository: "group/sub/app", branch: "feature/login" },
    base: { repository: "upstream/app", branch: "trunk" },
  });
});

test("glab sign-in and missing CLI failures explain how to fix them", async () => {
  await serve("sign-in");

  expect((await threadPullRequests(thread(), [repository], signal))[0]?.result).toEqual({
    status: "unavailable",
    reason: "sign-in",
    message: `Sign in with glab auth login --hostname ${host} to see merge requests.`,
  });

  process.env.PATH = gitOnly;

  expect((await threadPullRequests(thread(), [repository], signal))[0]?.result).toEqual({
    status: "unavailable",
    reason: "missing-cli",
    message: "Install GitLab CLI (glab) to see merge requests.",
  });
});

test("Chef refuses to create GitLab merge requests without calling gh or glab", async () => {
  await serve("ok");

  await expect(
    createPullRequest(
      thread(),
      [repository],
      { repositoryId, title: "Add login", body: "" },
      signal,
    ),
  ).rejects.toThrow("Chef can't create GitLab merge requests yet.");

  expect(await calls()).toEqual([]);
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

  const result = await forgeItems([project(`https://${host}/group/sub/app.git`, null)]);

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

  expect((await forgeItems([project(`git@${host}:group/sub/app.git`, "gitlab")])).problems).toEqual(
    [
      {
        hostname: host,
        reason: "sign-in",
        message: `Sign in with glab auth login --hostname ${host} to see your merge requests and issues.`,
      },
    ],
  );

  process.env.PATH = gitOnly;

  expect((await forgeItems([project(`git@${host}:group/sub/app.git`, "gitlab")])).problems).toEqual(
    [
      {
        hostname: host,
        reason: "missing-cli",
        message: "Install GitLab CLI (glab) to see your merge requests and issues.",
      },
    ],
  );
});
