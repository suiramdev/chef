import { execFileSync } from "node:child_process";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Effect, Schema } from "effect";
import type { Page } from "playwright";

import { runEffect } from "./effect-runner";
import { createTeam, withPiDesktop } from "./pi-fixture";
import { firstUserText, submit } from "./pi-model-server";

type Desktop = Parameters<Parameters<typeof withPiDesktop>[0]>[0];

const repositoryName = "ada/engine";
const web = `https://github.com/${repositoryName}`;

function git(directory: string, ...args: string[]) {
  return execFileSync("git", ["-C", directory, ...args], { encoding: "utf8" }).trim();
}

const commitAs = [
  "-c",
  "user.name=Chef test",
  "-c",
  "user.email=test@example.invalid",
  "-c",
  "commit.gpgsign=false",
  "-c",
  "core.hooksPath=/dev/null",
];

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

const listed = (number: number, title: string) => ({
  number,
  title,
  body: "",
  url: `${web}/issues/${number}`,
  createdAt: "2026-10-01T09:00:00Z",
  updatedAt: `2026-10-${10 + number}T09:00:00Z`,
  author: { login: "grace" },
  repository: { nameWithOwner: repositoryName },
  labels: { nodes: [{ name: "bug", color: "d73a4a" }] },
  comments: { totalCount: 1 },
});

const pullRequest = {
  __typename: "PullRequest",
  ...listed(12, "Fix cache invalidation"),
  state: "OPEN",
  mergeable: "MERGEABLE",
  isDraft: false,
  headRefName: "fix/cache",
  reviewDecision: "REVIEW_REQUIRED",
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
};

const issue = { __typename: "Issue", ...listed(7, "Crash on empty config"), state: "OPEN" };
const otherIssue = { ...issue, ...listed(9, "Keep names short") };

const shared = {
  createdAt: "2026-10-01T09:00:00Z",
  updatedAt: "2026-10-05T09:00:00Z",
  locked: false,
  viewerCanUpdate: true,
  author: { login: "grace" },
  authorAssociation: "MEMBER",
  reactions: { totalCount: 0 },
  labels: { nodes: [{ name: "bug", color: "d73a4a" }] },
  assignees: { nodes: [{ login: "ada" }] },
  milestone: null,
  participants: { nodes: [{ login: "grace" }, { login: "ada" }] },
  comments: { totalCount: 1 },
};

const comment = (id: string, body: string, login = "grace") => ({
  __typename: "IssueComment",
  id,
  createdAt: "2026-10-02T09:00:00Z",
  author: { login },
  authorAssociation: "MEMBER",
  body,
  reactions: { totalCount: 0 },
});

const issueItem = {
  ...shared,
  title: "Crash on empty config",
  body: "Steps:\n\n1. Delete the config\n2. Launch",
  url: `${web}/issues/7`,
  state: "OPEN",
  timelineItems: {
    pageInfo: { hasPreviousPage: false },
    nodes: [comment("IC_7", "The parser returns null.")],
  },
  linked: { nodes: [] },
};

const pullRequestFields = {
  id: "PR_12",
  number: 12,
  title: "Fix cache invalidation",
  body: "Stale entries **survive** a reload.",
  url: `${web}/pull/12`,
  state: "OPEN",
  isDraft: false,
  baseRepository: {
    nameWithOwner: repositoryName,
    mergeCommitAllowed: true,
    squashMergeAllowed: true,
    rebaseMergeAllowed: false,
  },
  baseRefName: "main",
  headRefName: "fix/cache",
  headRefOid: "abc123",
  mergeable: "MERGEABLE",
  mergeStateStatus: "CLEAN",
  reviewDecision: "REVIEW_REQUIRED",
  additions: 2,
  deletions: 1,
  changedFiles: 1,
};

const commit = {
  oid: "abc123",
  abbreviatedOid: "abc123",
  messageHeadline: "Clear stale entries",
  committedDate: "2026-10-01T08:00:00Z",
  url: `${web}/commit/abc123`,
  author: { name: "Grace", user: { login: "grace" } },
};

const checks = {
  nodes: [
    {
      commit: {
        statusCheckRollup: {
          contexts: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [
              {
                __typename: "CheckRun",
                name: "unit",
                status: "COMPLETED",
                conclusion: "SUCCESS",
                detailsUrl: `${web}/actions/runs/1/job/2`,
                startedAt: "2026-10-01T09:00:00Z",
                completedAt: "2026-10-01T09:01:30Z",
              },
            ],
          },
        },
      },
    },
  ],
};

const pullRequestItem = {
  ...pullRequestFields,
  ...shared,
  commits: checks,
  timelineItems: {
    pageInfo: { hasPreviousPage: false },
    nodes: [
      { __typename: "PullRequestCommit", commit },
      comment("IC_1", "Does this cover the disk cache?"),
    ],
  },
  linked: {
    nodes: [
      {
        number: 7,
        title: "Crash on empty config",
        url: `${web}/issues/7`,
        state: "OPEN",
        repository: { nameWithOwner: repositoryName },
      },
    ],
  },
  headRepository: { nameWithOwner: repositoryName },
  baseRef: { refUpdateRule: null },
  history: { totalCount: 1, nodes: [{ commit }] },
  reviewThreads: { pageInfo: { hasPreviousPage: false }, nodes: [] },
  reviewRequests: { nodes: [{ requestedReviewer: { login: "ada" } }] },
  latestOpinionatedReviews: { nodes: [] },
  latestReviews: { nodes: [] },
};

const choices = {
  defaultBranchRef: { name: "main" },
  refs: { nodes: [{ name: "main" }, { name: "fix/cache" }] },
  labels: { nodes: [{ name: "bug", color: "d73a4a" }] },
  assignableUsers: { nodes: [{ login: "ada" }, { login: "grace" }] },
  milestones: { nodes: [] },
  pullRequestTemplates: [{ body: "## Summary\n" }],
};

const files = [
  {
    filename: "src/cache.ts",
    status: "modified",
    additions: 2,
    deletions: 1,
    patch:
      "@@ -1,3 +1,4 @@\n export const cache = new Map();\n-cache.clear;\n+cache.clear();\n+cache.size;\n export default cache;",
  },
];

const fakeGh = (statePath: string) => `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const statePath = ${JSON.stringify(statePath)};
const state = fs.existsSync(statePath)
  ? JSON.parse(fs.readFileSync(statePath, "utf8"))
  : { writes: [], comments: [], merged: false, signedOut: false };
const save = () => fs.writeFileSync(statePath, JSON.stringify(state));
const reply = (body) => process.stdout.write(JSON.stringify(body));
const valueOf = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const text = args.join("\\n");
const fixtures = ${JSON.stringify({ pullRequest, issue, otherIssue, issueItem, pullRequestItem, choices, files, pullRequestFields, checks })};
const repository = (extra) => ({
  data: { viewer: { login: "ada" }, repository: { nameWithOwner: "${repositoryName}", viewerPermission: "WRITE", isArchived: false, ...extra } },
});
const node = () => ({
  ...fixtures.pullRequestItem,
  headRefOid: state.headCommit ?? fixtures.pullRequestItem.headRefOid,
  state: state.merged ? "MERGED" : "OPEN",
  timelineItems: {
    ...fixtures.pullRequestItem.timelineItems,
    nodes: [...fixtures.pullRequestItem.timelineItems.nodes, ...state.comments],
  },
});
if (args[0] === "--version") {
  console.log("gh version 2.62.0 (fixture)");
} else if (args[0] === "auth") {
  reply({ hosts: { "github.com": [{ state: "success", active: true, login: "ada" }] } });
} else if (state.signedOut) {
  process.stderr.write("To get started with GitHub CLI, please run:  gh auth login\\n");
  process.exit(4);
} else if (args.includes("graphql")) {
  if (text.includes("mergePullRequest(")) {
    state.merged = true;
    state.writes.push({ endpoint: "merge", input: { method: /method=(\\w+)/.exec(text)[1] } });
    save();
    reply({ data: { mergePullRequest: { pullRequest: { ...node(), state: "MERGED" } } } });
  } else if (text.includes("search=")) {
    const issues = text.includes("search=is:issue");
    const wanted = text.includes("is:closed")
      ? []
      : issues
        ? [fixtures.issue, fixtures.otherIssue]
        : [fixtures.pullRequest];
    const mine = text.includes("repo:") || text.includes("review-requested:@me") || (issues && text.includes("assignee:@me"));
    reply({ data: { search: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: mine || !text.includes("@me") ? wanted : [] } } });
  } else if (text.includes("pullRequestTemplates")) {
    reply(repository(fixtures.choices));
  } else if (text.includes("item: pullRequest(")) {
    reply(repository({ item: { ...node(), number: Number(/pullRequest\\(number: (\\d+)/.exec(text)[1]) } }));
  } else if (text.includes("item: issue(")) {
    reply(repository({ item: fixtures.issueItem }));
  } else if (text.includes("pullRequest(number:")) {
    reply(repository({ pullRequest: fixtures.pullRequestFields }));
  } else {
    reply({ data: { repository: { nameWithOwner: "${repositoryName}", defaultBranchRef: { name: "main" }, parent: null, pullRequests: { nodes: [] }, ref: null } } });
  }
} else {
  const method = valueOf("--method") ?? "GET";
  const endpoint = args.find((arg) => arg.startsWith("repos/")) ?? "";
  const input = valueOf("--input") ? JSON.parse(fs.readFileSync(valueOf("--input"), "utf8")) : null;
  if (method !== "GET") {
    state.writes.push({ endpoint, input });
    if (endpoint.endsWith("/comments"))
      state.comments.push({
        ...fixtures.issueItem.timelineItems.nodes[0],
        id: "IC_new_" + state.comments.length,
        createdAt: new Date().toISOString(),
        author: { login: "ada" },
        body: input.body,
      });
    save();
  }
  if (endpoint.includes("/files?")) reply(fixtures.files);
  else if (method === "POST" && endpoint === "repos/${repositoryName}/pulls") reply({ number: 13 });
  else if (method === "POST" && endpoint.endsWith("/labels")) reply(input.labels.map((name) => ({ name })));
  else reply({ id: 1 });
}
`;

const State = Schema.fromJsonString(
  Schema.Struct({
    writes: Schema.Array(Schema.Struct({ endpoint: Schema.String, input: Schema.Unknown })),
  }),
);

async function prepare(desktop: Desktop) {
  const forgeBin = path.join(desktop.directory, "forge-bin");
  const statePath = path.join(desktop.directory, "gh-state.json");
  const engine = path.join(desktop.directory, "engine");
  const published = path.join(desktop.directory, "engine-published.git");

  await mkdir(forgeBin, { recursive: true });
  await writeFile(path.join(forgeBin, "gh"), fakeGh(statePath));
  await chmod(path.join(forgeBin, "gh"), 0o755);

  execFileSync("git", ["init", "--initial-branch=main", engine]);
  await writeFile(path.join(engine, "README.txt"), "Committed content\n");
  git(engine, "add", "README.txt");
  git(engine, ...commitAs, "commit", "-m", "Fixture");
  git(engine, "remote", "add", "origin", `git@github.com:${repositoryName}.git`);
  git(engine, "config", "core.sshCommand", "false");
  execFileSync("git", ["init", "--bare", "--initial-branch=main", published]);
  git(engine, "config", `url.${published}.pushInsteadOf`, `git@github.com:${repositoryName}.git`);

  return {
    engine,
    published,
    environment: { PATH: [forgeBin, process.env.PATH].join(path.delimiter) },
    writes: async () =>
      Schema.decodeUnknownSync(State)(await readFile(statePath, "utf8")).writes.map(
        (write) => write,
      ),
    moveHead: async (headCommit: string) => {
      const state = await readFile(statePath, "utf8").catch(
        () => '{"writes":[],"comments":[],"merged":false,"signedOut":false}',
      );

      await writeFile(statePath, JSON.stringify({ ...JSON.parse(state), headCommit }));
    },
    signOut: () => writeFile(statePath, JSON.stringify({ writes: [], signedOut: true })),
  };
}

async function openContributions(window: Page, engine: string) {
  const created = await request(window, {
    type: "create-project",
    name: "Product",
    sources: [{ type: "local", path: engine }],
  });

  if (created.type !== "project-created") throw new Error("Expected Project creation");

  await window
    .getByRole("navigation", { name: "Main", exact: true })
    .getByRole("link", { name: "Contributions", exact: true })
    .click();

  return window.getByRole("region", { name: "Contributions", exact: true });
}

const run = (body: Parameters<typeof withPiDesktop>[0]) =>
  runEffect(Effect.tryPromise({ try: () => withPiDesktop(body), catch: (cause) => cause }));

test("a pull request is found, read, commented on, reviewed on a line and merged from Contributions", () =>
  run(async (desktop, pi) => {
    const forge = await prepare(desktop);
    const { window } = await pi.launch(forge.environment);
    await desktop.resize(1440, 900);
    const page = await openContributions(window, forge.engine);
    const row = page
      .getByRole("region", { name: /Waiting on your review/ })
      .getByRole("link", { name: /Fix cache invalidation/ });

    await expect(row).toContainText(`${repositoryName}#12`);
    await expect(row).toContainText("Passed");

    await window.keyboard.press("/");
    const filter = page.getByRole("searchbox", { name: /Filter by title/ });

    await expect(filter).toBeFocused();

    await filter.fill("nothing-like-this");

    await expect(page.getByText("Nothing matches “nothing-like-this”")).toBeVisible();

    await filter.fill("cache");
    await desktop.screenshot(test.info().outputPath("contributions-list.png"));
    await filter.press("ArrowDown");

    await expect(row).toBeFocused();

    await window.keyboard.press("Enter");

    await expect(
      window.getByRole("heading", { name: "Fix cache invalidation", level: 1 }),
    ).toBeFocused();

    await expect(window.getByRole("tab", { name: /#12 Fix cache invalidation/ })).toBeVisible();
    await expect(window.getByText("Does this cover the disk cache?")).toBeVisible();
    await expect(window.getByRole("link", { name: "Open on GitHub" })).toHaveAttribute(
      "href",
      `${web}/pull/12`,
    );

    await desktop.screenshot(test.info().outputPath("contributions-pull-request.png"));
    await window.getByRole("textbox", { name: "Comment", exact: true }).fill("Yes, both caches.");
    await window.getByRole("button", { name: "Comment", exact: true }).click();

    await expect(
      window.getByRole("article", { name: "Comment by ada" }).getByText("Yes, both caches."),
    ).toBeVisible();

    await window.getByRole("button", { name: "Review changes" }).click();
    const file = window.getByRole("region", { name: "src/cache.ts" });

    await expect(file.getByText("cache.clear();")).toBeVisible();

    await file.getByRole("button", { name: "Comment on a line of src/cache.ts" }).click();
    const picker = window.getByRole("dialog");

    await picker.getByRole("textbox", { name: "Line" }).fill("3");
    await window.keyboard.press("Enter");
    const line = file.getByRole("form", { name: /line 3/i });

    await line.getByRole("textbox").fill("This line does nothing.");
    await line.getByRole("button", { name: "Add to review" }).click();

    await expect(file.getByRole("article", { name: "Comment not sent yet" })).toBeVisible();

    await window.getByRole("button", { name: "Finish review (1)" }).click();
    await window.getByRole("radio", { name: "Request changes" }).click();
    await desktop.screenshot(test.info().outputPath("contributions-review.png"));
    await window.getByRole("button", { name: "Send review" }).click();

    await expect(window.getByRole("button", { name: "Review changes" })).toBeVisible();

    await window.getByRole("tab", { name: /Conversation/ }).click();
    await window.getByRole("button", { name: "Squash and merge" }).click();
    const confirm = window.getByRole("alertdialog", { name: "Merge #12 into main?" });

    await confirm.getByRole("button", { name: "Squash and merge" }).click();

    await expect(confirm).toHaveCount(0);
    await expect(window.getByRole("region", { name: "Merge", exact: true })).toContainText(
      "Merged",
    );

    expect(await forge.writes()).toEqual([
      {
        endpoint: `repos/${repositoryName}/issues/12/comments`,
        input: { body: "Yes, both caches." },
      },
      {
        endpoint: `repos/${repositoryName}/pulls/12/reviews`,
        input: expect.objectContaining({
          commit_id: "abc123",
          event: "REQUEST_CHANGES",
          comments: [
            { path: "src/cache.ts", line: 3, side: "RIGHT", body: "This line does nothing." },
          ],
        }),
      },
      { endpoint: "merge", input: { method: "SQUASH" } },
    ]);

    await forge.signOut();
    await window.getByRole("link", { name: "Back to contributions" }).click();
    await page.getByRole("button", { name: "Refresh contributions" }).click();

    await expect(page.getByText("You’re signed out of github.com")).toBeVisible();
  }));

test("an agent reviews a pull request, its findings are read, dismissed and published, and a new commit puts it out of date", () =>
  run(async (desktop, pi) => {
    const forge = await prepare(desktop);
    const remote = `git@github.com:${repositoryName}.git`;
    const cache = path.join(forge.engine, "src", "cache.ts");

    git(forge.engine, "config", `url.${forge.published}.insteadOf`, remote);
    await mkdir(path.dirname(cache));
    await writeFile(
      cache,
      "export const cache = new Map();\ncache.clear;\nexport default cache;\n",
    );

    git(forge.engine, "add", ".");
    git(forge.engine, ...commitAs, "commit", "-m", "Add the cache");
    git(forge.engine, "push", "origin", "main");
    git(forge.engine, "checkout", "-b", "fix/cache");
    await writeFile(
      cache,
      "export const cache = new Map();\ncache.clear();\ncache.size;\nexport default cache;\n",
    );

    git(forge.engine, ...commitAs, "commit", "-am", "Clear stale entries");
    const headCommit = git(forge.engine, "rev-parse", "HEAD");

    git(forge.engine, "push", "origin", "HEAD:refs/pull/12/head");
    git(forge.engine, "checkout", "main");
    await forge.moveHead(headCommit);

    const finding = {
      path: "src/cache.ts",
      endLine: 3,
      rule: null,
      evidence: null,
      unverifiedReason: null,
      previousId: null,
    };

    pi.server.script(
      (sent) => firstUserText(sent).startsWith("Review this change and submit your review."),
      (_sent, step) =>
        step === 0
          ? {
              chunks: [
                { hold: "review" },
                { tool: { name: "bash", arguments: { command: "git rev-parse HEAD" } } },
              ],
            }
          : submit({
              verdict: "findings",
              summary:
                "The cache is now cleared when the module loads. Two lines need another look.",
              findings: [
                {
                  ...finding,
                  severity: "minor",
                  startLine: 3,
                  title: "This line does nothing",
                  problem: "`cache.size` is read and thrown away.",
                  suggestion: "Remove the line.",
                  state: "unverified",
                  unverifiedReason: "Nothing shows whether the read was meant to be logged.",
                },
                {
                  ...finding,
                  severity: "blocker",
                  startLine: 2,
                  endLine: 2,
                  title: "Importing the cache empties it",
                  problem:
                    "`cache.clear()` runs on every import, so entries never survive a reload.",
                  suggestion: "Clear the cache from the function that invalidates it.",
                  state: "confirmed",
                  evidence: {
                    command: "node --test cache.test.ts",
                    output: "not ok 1 - keeps entries after a second import\n# fail 1",
                  },
                },
              ],
            }),
    );

    const { window } = await pi.launch(forge.environment);

    await desktop.resize(1440, 900);
    await createTeam(window);
    const page = await openContributions(window, forge.engine);
    const openReview = async () => {
      await page.getByRole("link", { name: /Fix cache invalidation/ }).click();
      await window.getByRole("tab", { name: /^AI review/ }).click();
    };

    await openReview();

    await expect(window.getByRole("combobox", { name: "Agent" })).toContainText("Reviewer");

    await window.getByRole("textbox", { name: "Note (optional)" }).fill("Check the disk cache.");
    await desktop.screenshot(test.info().outputPath("ai-review-start.png"));
    await window.getByRole("button", { name: "Start AI review" }).click();
    const progress = window.getByRole("region", { name: "AI review in progress" });

    await expect(progress).toContainText("Reviewer is reviewing…");

    await pi.server.waiting("review");
    await desktop.screenshot(test.info().outputPath("ai-review-running.png"));
    await window.getByRole("link", { name: "Back to contributions" }).click();
    await openReview();

    await expect(progress).toBeVisible();

    pi.server.release("review");
    const findings = window.getByRole("list", { name: "AI review findings" });

    await expect(findings.getByRole("article")).toHaveCount(2);
    await expect(findings.getByRole("article").first()).toContainText(
      "Importing the cache empties it",
    );

    await expect(findings.getByRole("article").first()).toContainText("node --test cache.test.ts");
    await expect(findings.getByRole("article").last()).toContainText(
      "Nothing shows whether the read was meant to be logged.",
    );

    await desktop.screenshot(test.info().outputPath("ai-review-findings.png"));
    await findings.getByRole("button", { name: "Open src/cache.ts:2" }).click();
    const file = window.getByRole("region", { name: "src/cache.ts" });

    await expect(
      file.getByRole("article", { name: "Blocker: Importing the cache empties it" }),
    ).toBeVisible();

    await expect(
      file.getByRole("article", { name: "Minor: This line does nothing" }),
    ).toBeVisible();

    await desktop.screenshot(test.info().outputPath("ai-review-files.png"));
    await window.getByRole("tab", { name: /^AI review/ }).click();
    await findings.getByRole("button", { name: "Dismiss This line does nothing" }).click();
    await findings
      .getByRole("textbox", { name: "Why dismiss This line does nothing" })
      .fill("It warms the counter.");

    await findings.getByRole("button", { name: "Dismiss", exact: true }).click();

    await expect(findings.getByRole("article")).toHaveCount(1);
    await expect(
      window.getByRole("list", { name: "Dismissed and resolved findings" }),
    ).toContainText("It warms the counter.");

    await window.getByRole("button", { name: "Publish…" }).click();
    const dialog = window.getByRole("dialog", { name: "Publish AI review" });

    await expect(dialog.getByRole("region", { name: "Line comments" })).toContainText(
      "Importing the cache empties it",
    );

    await desktop.screenshot(test.info().outputPath("ai-review-publish.png"));

    expect(await forge.writes()).toEqual([]);

    await dialog.getByRole("textbox", { name: "Message" }).fill("One blocker to fix.");
    await dialog.getByRole("button", { name: "Publish to GitHub" }).click();

    await expect(dialog).toHaveCount(0);
    await expect(findings.getByText("Published", { exact: true })).toBeVisible();

    expect(await forge.writes()).toEqual([
      {
        endpoint: `repos/${repositoryName}/pulls/12/reviews`,
        input: {
          commit_id: headCommit,
          event: "COMMENT",
          body: "One blocker to fix.",
          comments: [
            {
              path: "src/cache.ts",
              line: 2,
              side: "RIGHT",
              body: expect.stringContaining("Importing the cache empties it"),
            },
          ],
        },
      },
    ]);

    await forge.moveHead("0123456789abcdef0123456789abcdef01234567");
    await window.getByRole("button", { name: "More actions", exact: true }).click();
    await window.getByRole("menuitem", { name: "Refresh" }).click();

    await expect(window.getByText("Out of date", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("ai-review-out-of-date.png"));
  }));

test("an issue starts a mission with the issue tagged, shows it, hands off to an agent, and its branch becomes a pull request", () =>
  run(async (desktop, pi) => {
    const forge = await prepare(desktop);
    const { window } = await pi.launch(forge.environment);
    await desktop.resize(1440, 900);
    const page = await openContributions(window, forge.engine);

    await page.getByRole("tab", { name: /Issues/ }).click();
    await page.getByRole("link", { name: /Crash on empty config/ }).click();

    await expect(window.getByText("The parser returns null.")).toBeVisible();

    await window.getByRole("button", { name: "More ways to start work" }).click();
    await window.getByRole("menuitem", { name: "Hand off" }).hover();

    await expect(window.getByText(/Opens the agent’s chat with this issue tagged/)).toBeVisible();

    await desktop.screenshot(test.info().outputPath("contributions-hand-off.png"));
    await window.getByRole("menuitem", { name: /^Recruiter/ }).click();

    await expect(window.getByRole("combobox", { name: "Message" })).toContainText(
      "Work on #7 Crash on empty config",
    );

    await window
      .getByRole("tablist", { name: "Open pages", exact: true })
      .getByRole("tab", { name: /#7 Crash on empty config/ })
      .click();

    await window.getByRole("button", { name: "Start mission", exact: true }).click();
    const composer = window.getByRole("combobox", { name: "Prompt" });

    await expect(composer).toContainText("#7 Crash on empty config");
    await expect(composer).toContainText("then open a pull request that closes it.");
    await expect(composer).toBeFocused();

    await window.keyboard.type(" See @cache");

    await expect(
      window
        .getByRole("listbox", { name: "Context suggestions", exact: true })
        .getByRole("group", { name: "Pull requests", exact: true })
        .getByRole("option", { name: /Fix cache invalidation/ }),
    ).toBeVisible();

    for (let index = 0; index < "@cache".length; index += 1)
      await window.keyboard.press("Backspace");

    await window.keyboard.type("#");
    const issues = window.getByRole("listbox", { name: "Issues and missions", exact: true });

    await expect(
      issues
        .getByRole("group", { name: "Issues", exact: true })
        .getByRole("option", { name: /Keep names short/ }),
    ).toBeVisible();

    await expect(issues.getByRole("option", { name: /Fix cache invalidation/ })).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("issue-menu.png"));
    await window.keyboard.press("Backspace");
    await window.keyboard.type("!cache");

    await window.getByRole("option", { name: /Fix cache invalidation/ }).click();

    await expect(composer).toContainText("#12 Fix cache invalidation");

    await desktop.screenshot(test.info().outputPath("contributions-new-mission.png"));
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByText("Fixture streamed reply.")).toBeVisible();

    const [asked] = pi.server.conversationRequests();
    const prompt = JSON.stringify(asked?.messages);
    const document = /[^\s"\\]+forge-mentions[^\s"\\]+issue-7[^\s"\\]*\.md/.exec(prompt)?.[0] ?? "";

    expect(await readFile(document, "utf8")).toContain("The parser returns null.");

    const snapshot = await request(window, { type: "snapshot" });

    if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");
    const [mission] = snapshot.snapshot.missions;
    const [workspace] = mission?.workspaces ?? [];

    if (!mission || !workspace?.branch) throw new Error("Expected a mission with a branch");
    await writeFile(path.join(workspace.workspacePath, "config.ts"), "export const config = {};\n");
    git(workspace.workspacePath, "add", ".");
    git(workspace.workspacePath, ...commitAs, "commit", "-m", "Handle an empty config");

    await window
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("link", { name: "Contributions", exact: true })
      .click();

    await page.getByRole("tab", { name: /Issues/ }).click();
    await page.getByRole("button", { name: "Refresh contributions" }).click();

    await expect(page.getByRole("link", { name: /Crash on empty config/ })).toContainText(
      "Has a mission",
    );

    await page.getByRole("link", { name: /Crash on empty config/ }).click();

    await expect(window.getByRole("link", { name: "Open mission" })).toBeVisible({
      timeout: 60_000,
    });

    await window.getByRole("link", { name: "Back to contributions" }).click();
    await page.getByRole("link", { name: "New pull request" }).click();
    const form = window.getByRole("form", { name: "New pull request" });

    await expect(form.getByText("1 commit, 1 file")).toBeVisible();
    await expect(form.getByText("Creating it publishes this branch.")).toBeVisible();
    await expect(form.getByRole("textbox", { name: "Title" })).toHaveValue(
      "Handle an empty config",
    );

    pi.server.generate("commit-message", (asking) =>
      submit({
        title: "Survive an empty config",
        body: asking.kind === "commit-message" ? "Defaults to an empty object.\n\nCloses #7" : "",
      }),
    );

    await form.getByRole("button", { name: "Write from the changes" }).click();

    await expect(form.getByRole("textbox", { name: "Title" })).toHaveValue(
      "Survive an empty config",
    );

    await desktop.screenshot(test.info().outputPath("contributions-new-pull-request.png"));
    await form.getByRole("button", { name: "Create pull request" }).click();

    await expect(window.getByRole("link", { name: "Open on GitHub" })).toBeVisible();

    expect(git(forge.published, "rev-parse", `refs/heads/${workspace.branch}`)).toBe(
      git(workspace.workspacePath, "rev-parse", "HEAD"),
    );

    expect(await forge.writes()).toEqual([
      {
        endpoint: `repos/${repositoryName}/pulls`,
        input: expect.objectContaining({
          title: "Survive an empty config",
          head: workspace.branch,
          base: "main",
          body: "Defaults to an empty object.\n\nCloses #7",
          draft: false,
        }),
      },
    ]);
  }));
