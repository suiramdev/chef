import { execFileSync } from "node:child_process";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Effect } from "effect";
import type { Page } from "playwright";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";
import { runEffect } from "./effect-runner";

const host = "gitlab.example.org";

function git(repository: string, ...args: string[]) {
  return execFileSync("git", ["-C", repository, ...args], { encoding: "utf8" }).trim();
}

async function repository(directory: string, remote: string) {
  execFileSync("git", ["init", "--initial-branch=main", directory]);
  await writeFile(path.join(directory, "README.txt"), "Committed content\n");
  git(directory, "add", "README.txt");
  git(
    directory,
    "-c",
    "user.name=Chef test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "-m",
    "Fixture",
  );

  git(directory, "remote", "add", "origin", remote);
}

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

const listQuery =
  "state=opened&order_by=updated_at&sort=desc&per_page=100&with_labels_details=true";

const gitlabItem = (iid: number, kind: "merge_requests" | "issues", title: string) => ({
  iid,
  title,
  description: "Mirrors the GitHub lookup through **glab**.",
  web_url: `https://${host}/group/sub/billing/-/${kind}/${iid}`,
  created_at: "2026-10-01T09:00:00Z",
  updated_at: `2026-10-${10 + (iid % 10)}T09:00:00Z`,
  author: { username: "camille" },
  references: { full: `group/sub/billing${kind === "issues" ? "#" : "!"}${iid}` },
  labels: [{ name: "backend", color: "#1f75cb" }],
  user_notes_count: 1,
  draft: iid === 12,
  source_branch: "feat/glab-mr",
});

const glabRoutes: ReadonlyArray<readonly [string, unknown]> = [
  ["user", { username: "ada" }],
  [
    `merge_requests?scope=all&reviewer_username=ada&${listQuery}`,
    [gitlabItem(87, "merge_requests", "Add glab MR client")],
  ],
  [`merge_requests?scope=assigned_to_me&${listQuery}`, []],
  [
    `merge_requests?scope=created_by_me&${listQuery}`,
    [gitlabItem(12, "merge_requests", "Nested GitLab namespaces in remote parse")],
  ],
  [`issues?scope=assigned_to_me&${listQuery}`, [gitlabItem(4, "issues", "Pipeline flakes")]],
  [`issues?scope=created_by_me&${listQuery}`, []],
  [
    "projects/group%2Fsub%2Fbilling",
    {
      id: 42,
      path_with_namespace: "group/sub/billing",
      default_branch: "main",
      merge_method: "merge",
      squash_option: "default_on",
    },
  ],
  ["projects/42/repository/branches", [{ name: "main" }, { name: "release" }]],
  [
    "projects/42/pipelines/9/jobs",
    [
      { name: "lint", status: "success", web_url: `https://${host}/jobs/1` },
      { name: "test", status: "success", web_url: `https://${host}/jobs/2` },
    ],
  ],
];

const pullRequestNode = {
  __typename: "PullRequest",
  number: 412,
  title: "Tighten forge-items filter",
  body: "",
  url: "https://github.com/ada/engine/pull/412",
  createdAt: "2026-10-01T09:00:00Z",
  updatedAt: "2026-10-15T09:00:00Z",
  author: { login: "grace" },
  repository: { nameWithOwner: "ada/engine" },
  labels: { nodes: [{ name: "daemon", color: "d73a4a" }] },
  comments: { totalCount: 0 },
  isDraft: false,
  headRefName: "fix/filter",
  reviewDecision: "REVIEW_REQUIRED",
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
};

const ghSearch = {
  data: Object.fromEntries(
    [
      "reviewRequested",
      "assignedPullRequests",
      "authoredPullRequests",
      "assignedIssues",
      "authoredIssues",
    ].map((alias) => [alias, { nodes: alias === "reviewRequested" ? [pullRequestNode] : [] }]),
  ),
};

const fakeGlab = (statePath: string) => `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const routes = ${JSON.stringify(glabRoutes)};
const statePath = ${JSON.stringify(statePath)};
const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")) : { writes: [] };
const save = () => fs.writeFileSync(statePath, JSON.stringify(state));
const method = args.includes("--method") ? args[args.indexOf("--method") + 1] : "GET";
const fields = Object.fromEntries(
  args.flatMap((arg, index) => {
    if (args[index - 1] !== "--raw-field") return [];
    const at = arg.indexOf("=");
    return [[arg.slice(0, at), arg.slice(at + 1)]];
  }),
);
const node = () => ({
  iid: 87,
  title: state.request.title,
  description: state.request.description,
  web_url: "https://${host}/group/sub/billing/-/merge_requests/87",
  state: state.request.merged ? "merged" : "opened",
  draft: false,
  target_project_id: 42,
  target_branch: state.request.target,
  source_branch: state.request.source,
  sha: "abc123",
  has_conflicts: false,
  detailed_merge_status: "mergeable",
  changes_count: "3",
  head_pipeline: { id: 9, project_id: 42, status: "success", web_url: null },
});
function reply(body) {
  if (args.includes("--paginate") || args.includes("ndjson")) {
    const rows = Array.isArray(body) ? body : [body];
    process.stdout.write(rows.map((row) => JSON.stringify(row)).join("\\n") + (rows.length ? "\\n" : ""));
  } else {
    process.stdout.write(JSON.stringify(body));
  }
}
if (args[0] === "--version" || args[0] === "version") {
  console.log("glab 1.125.0 (fixture)");
} else if (args[0] === "auth") {
  process.stderr.write("${host}\\n  ✓ Logged in to ${host} as ada (/fixture/config.yml)\\n");
} else {
  const endpoint = args.at(-1);
  if (method !== "GET" && endpoint !== "graphql") {
    state.writes.push({ method, endpoint, fields });
    save();
  }
  if (endpoint === "graphql") {
    reply({ data: { project: { mergeRequest: { diffStatsSummary: { additions: 42, deletions: 7 } } } } });
  } else if (method === "POST" && endpoint === "projects/42/merge_requests") {
    state.request = {
      title: fields.title,
      description: fields.description,
      target: fields.target_branch,
      source: fields.source_branch,
      merged: false,
    };
    save();
    reply(node());
  } else if (method === "PUT" && endpoint === "projects/42/merge_requests/87/merge") {
    state.request.merged = true;
    save();
    reply(node());
  } else if (method === "PUT" && endpoint === "projects/42/merge_requests/87") {
    state.request = { ...state.request, title: fields.title, description: fields.description, target: fields.target_branch };
    save();
    reply(node());
  } else if (endpoint.startsWith("projects/42/merge_requests?")) {
    reply(state.request ? [{ iid: 87, state: state.request.merged ? "merged" : "opened", source_project_id: 42 }] : []);
  } else if (endpoint === "projects/42/merge_requests/87" && state.request) {
    reply(node());
  } else {
    const route = routes.find(([prefix]) => endpoint.startsWith(prefix));
    if (!route) {
      process.stderr.write("glab: 404 Not Found (HTTP 404)\\n");
      process.exit(1);
    }
    reply(route[1]);
  }
}
`;

const fakeGh = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === "--version") console.log("gh version 2.62.0 (fixture)");
else if (args[0] === "auth")
  console.log(JSON.stringify({ hosts: { "github.com": [{ state: "success", active: true, login: "ada" }] } }));
else if (args[0] === "api") process.stdout.write(${JSON.stringify(JSON.stringify(ghSearch))});
else process.exit(1);
`;

test("GitLab merge requests show beside GitHub pull requests with their own badge, number and wording, a Mission creates, edits and merges its merge request through glab, and Settings switches only govern the repository picker", async () => {
  await runEffect(
    Effect.tryPromise({
      try: () =>
        withDesktop(async (desktop) => {
          const forgeBin = path.join(desktop.directory, "forge-bin");
          await mkdir(forgeBin, { recursive: true });

          const glabState = path.join(desktop.directory, "glab-state.json");

          for (const [name, script] of [
            ["glab", fakeGlab(glabState)],
            ["gh", fakeGh],
          ] as const) {
            await writeFile(path.join(forgeBin, name), script);
            await chmod(path.join(forgeBin, name), 0o755);
          }

          const engine = path.join(desktop.directory, "engine");
          const billing = path.join(desktop.directory, "billing");
          const web = path.join(desktop.directory, "web");
          await repository(engine, "git@github.com:ada/engine.git");
          await repository(billing, `git@${host}:group/sub/billing.git`);
          const published = path.join(desktop.directory, "billing-published.git");
          execFileSync("git", ["init", "--bare", "--initial-branch=main", published]);
          git(
            billing,
            "config",
            `url.${published}.pushInsteadOf`,
            `git@${host}:group/sub/billing.git`,
          );

          await repository(web, "https://git.example.test/ada/web.git");
          const fixture = await installClaudeFixture(desktop.directory);
          const window = await desktop.launch({
            PATH: [forgeBin, fixture.binDirectory, process.env.PATH].join(path.delimiter),
            CHEF_FIXTURE_LOG_FILE: fixture.logFile,
          });

          const created = await request(window, {
            type: "create-project",
            name: "Product",
            sources: [engine, billing, web].map((item) => ({ type: "local", path: item })),
          });

          if (created.type !== "project-created") throw new Error("Expected Project creation");
          const project = created.snapshot.projects.find((item) => item.id === created.projectId);

          if (!project) throw new Error("Expected the registered Project");

          expect(project.repositories.map((item) => [item.name, item.provider])).toEqual([
            ["billing", "gitlab"],
            ["engine", "github"],
            ["web", null],
          ]);

          await desktop.resize(1280, 860);
          await window
            .getByRole("navigation", { name: "Main", exact: true })
            .getByRole("link", { name: "Change requests & issues", exact: true })
            .click();

          const page = window.getByRole("region", { name: "Change requests & issues" });

          await expect(page.getByText(/across 2 repositories in your projects/)).toBeVisible();
          await expect(page.getByRole("tab", { name: /Change requests/ })).toBeVisible();

          const mergeRequest = page.getByRole("button", { name: /Add glab MR client/ });
          const pullRequest = page.getByRole("button", { name: /Tighten forge-items filter/ });

          await expect(mergeRequest).toContainText("MR");
          await expect(mergeRequest).toContainText("group/sub/billing!87");
          await expect(mergeRequest).toContainText("Open merge request");
          await expect(pullRequest).toContainText("PR");
          await expect(pullRequest).toContainText("ada/engine#412");
          await expect(
            page.getByRole("button", { name: /Nested GitLab namespaces/ }),
          ).toContainText("Draft merge request");

          await mergeRequest.click();
          const details = window.getByRole("complementary", { name: "Details" });

          await expect(details.getByRole("link", { name: "Open on GitLab" })).toHaveAttribute(
            "href",
            `https://${host}/group/sub/billing/-/merge_requests/87`,
          );

          await desktop.screenshot(test.info().outputPath("gitlab-mixed-list.png"));

          await page.getByRole("tab", { name: /Issues/ }).click();

          await expect(page.getByRole("button", { name: /Pipeline flakes/ })).toContainText(
            "group/sub/billing#4",
          );

          const account = created.snapshot.agentAccounts.find(
            (item) => item.harnessId === "claude" && item.configDirectory === null,
          );

          if (!account) throw new Error("Expected native default Claude account");
          const prompt = "Work in @billing and @web";
          const started = await request(window, {
            type: "start-mission",
            projectId: project.id,
            agentAccountId: account.id,
            mode: "worktree",
            prompt,
            context: {
              mentions: project.repositories
                .filter((item) => item.name !== "engine")
                .map((item) => {
                  const start = prompt.indexOf(`@${item.name}`);

                  return {
                    start,
                    end: start + item.name.length + 1,
                    target: { type: "repository" as const, repositoryId: item.id },
                  };
                }),
              attachmentIds: [],
            },
            model: null,
            effort: null,
            fastMode: false,
            approvalMode: "ask",
          });

          if (started.type !== "mission-started") throw new Error("Expected a thread");
          let workspaces: ReadonlyArray<{
            repositoryId: string;
            workspacePath: string;
            branch: string | null;
          }> = [];

          await expect
            .poll(async () => {
              const snapshot = await request(window, { type: "snapshot" });

              if (snapshot.type !== "snapshot") return undefined;
              const mission = snapshot.snapshot.missions.find(
                (item) => item.id === started.missionId,
              );

              workspaces = mission?.workspaces ?? [];

              return {
                workspaces: workspaces.length,
                activeRuns: snapshot.snapshot.activity.length,
              };
            })
            .toEqual({ workspaces: 2, activeRuns: 0 });

          for (const item of workspaces)
            await writeFile(path.join(item.workspacePath, "CHANGE.txt"), "Mission change\n");

          await window.evaluate((id) => {
            location.hash = `/missions/${id}`;
          }, started.missionId);

          const billingId = project.repositories.find((item) => item.name === "billing")?.id;
          const branch = workspaces.find((item) => item.repositoryId === billingId)?.branch;

          if (!branch) throw new Error("Expected the billing Mission branch");
          const section = window.getByRole("region", { name: "Merge requests", exact: true });

          await expect(
            section.getByText("No merge request on GitLab yet.", { exact: true }),
          ).toBeVisible();

          await expect(
            section.getByText(
              "This branch has no forge remote, so Chef can't look up its change request.",
              { exact: true },
            ),
          ).toBeVisible();

          await desktop.screenshot(test.info().outputPath("gitlab-mission-unknown-remote.png"));

          await section.getByRole("button", { name: "Create merge request", exact: true }).click();
          const form = section.getByRole("form", { name: "Create merge request", exact: true });

          await expect(
            form.getByText(
              `Creating publishes this branch's current commits to group/sub/billing:${branch} with your Git credentials, then opens a merge request into group/sub/billing:main with glab.`,
              { exact: true },
            ),
          ).toBeVisible();

          await form.getByLabel("Title", { exact: true }).fill("Add glab MR client");
          await form
            .getByLabel("Description", { exact: true })
            .fill("Mirrors the GitHub lookup through **glab**.");

          await desktop.screenshot(test.info().outputPath("gitlab-create-mr.png"));
          await form.getByRole("button", { name: "Create merge request", exact: true }).click();

          await expect(
            section.getByRole("link", { name: "!87 Add glab MR client", exact: true }),
          ).toHaveAttribute("href", `https://${host}/group/sub/billing/-/merge_requests/87`);

          expect(git(published, "rev-parse", `refs/heads/${branch}`)).toBe(
            git(billing, "rev-parse", "main"),
          );

          await section.getByRole("button", { name: "Details for !87", exact: true }).click();
          const pane = window.getByRole("region", { name: "Merge request details", exact: true });
          const article = pane.getByRole("article", { name: "Merge request !87", exact: true });

          await expect(article.getByText("MR", { exact: true })).toBeVisible();
          await expect(article.getByText("!87", { exact: true })).toBeVisible();
          await expect(article.getByRole("link", { name: "Open on GitLab" })).toBeVisible();
          await expect(article.getByText("+42", { exact: true })).toBeVisible();
          await expect(article.getByText("−7", { exact: true })).toBeVisible();
          await expect(article.getByText("3 files changed", { exact: true })).toBeVisible();
          await expect(
            pane.getByRole("list", { name: "Checks for !87", exact: true }).getByRole("listitem"),
          ).toHaveText([/^lint\s*Passed$/, /^test\s*Passed$/]);

          await expect(
            window.getByRole("tab", { name: "Merge request", exact: true }),
          ).toBeVisible();

          await desktop.screenshot(test.info().outputPath("gitlab-mr-detail.png"));

          await article.getByRole("button", { name: "Edit", exact: true }).click();
          const dialog = window.getByRole("dialog", {
            name: "Edit merge request !87",
            exact: true,
          });

          const base = dialog.getByRole("combobox", { name: "Base branch", exact: true });

          await expect(
            dialog.getByText("Changes are saved to GitLab with your glab sign-in.", {
              exact: true,
            }),
          ).toBeVisible();

          await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue(
            "Add glab MR client",
          );

          await expect(base).toBeEnabled();

          await dialog.getByLabel("Title", { exact: true }).fill("Ship the glab MR client");
          await base.fill("rel");
          await dialog.page().getByRole("option", { name: "release", exact: true }).click();
          await desktop.screenshot(test.info().outputPath("gitlab-edit-mr.png"));
          await dialog.getByRole("button", { name: "Save changes", exact: true }).click();

          await expect(dialog).toHaveCount(0);
          await expect(
            article.getByRole("heading", { name: "Ship the glab MR client", exact: true }),
          ).toBeVisible();

          await expect(
            article.getByText("group/sub/billing:release", { exact: true }),
          ).toBeVisible();

          await desktop.screenshot(test.info().outputPath("gitlab-merge-mr.png"));
          await article.getByRole("button", { name: "Merge MR", exact: true }).click();
          const confirm = window.getByRole("alertdialog", {
            name: "Merge !87 into release?",
            exact: true,
          });

          await expect(confirm.getByRole("radio", { name: "Squash and merge" })).toBeChecked();

          await confirm.getByRole("button", { name: "Squash and merge", exact: true }).click();

          await expect(confirm).toHaveCount(0);
          await expect(article.getByText("Merged", { exact: true })).toBeVisible();
          await expect(article.getByRole("button", { name: "Merge MR", exact: true })).toHaveCount(
            0,
          );

          const { writes } = JSON.parse(await readFile(glabState, "utf8"));

          expect(writes).toEqual([
            {
              method: "POST",
              endpoint: "projects/42/merge_requests",
              fields: {
                source_branch: branch,
                target_branch: "main",
                title: "Add glab MR client",
                description: "Mirrors the GitHub lookup through **glab**.",
              },
            },
            {
              method: "PUT",
              endpoint: "projects/42/merge_requests/87",
              fields: {
                title: "Ship the glab MR client",
                description: "Mirrors the GitHub lookup through **glab**.",
                target_branch: "release",
              },
            },
            {
              method: "PUT",
              endpoint: "projects/42/merge_requests/87/merge",
              fields: { sha: "abc123", squash: "true" },
            },
          ]);

          await window.evaluate(() => {
            location.hash = "/settings/forges";
          });

          const picker = window.getByRole("switch", {
            name: `Show ${host} in the repository picker`,
          });

          await expect(picker).toBeChecked();
          await expect(window.getByText("Show in repository picker").first()).toBeVisible();

          await desktop.screenshot(test.info().outputPath("gitlab-forges-picker.png"));
        }),
      catch: (cause) => cause,
    }),
  );
});
