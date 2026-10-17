import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Effect, Schema } from "effect";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import { runEffect } from "./effect-runner";

const GraphQLRequest = Schema.parseJson(
  Schema.Struct({
    query: Schema.String,
    variables: Schema.Record({ key: Schema.String, value: Schema.String }),
  }),
);

async function repository(directory: string, remote: string) {
  execFileSync("git", ["init", "--initial-branch=main", directory]);
  execFileSync("git", ["-C", directory, "remote", "add", "origin", remote]);
}

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

const shared = (repository: string, number: number, title: string, body: string) => ({
  number,
  title,
  body,
  url: `https://github.com/${repository}/${number}`,
  createdAt: "2026-10-01T09:00:00Z",
  updatedAt: "2026-10-16T09:00:00Z",
  author: { login: "grace" },
  repository: { nameWithOwner: repository },
  labels: { nodes: [{ name: "bug", color: "d73a4a" }] },
  comments: { totalCount: 2 },
});

const pullRequest = (repository: string, number: number, title: string, body = "") => ({
  __typename: "PullRequest",
  ...shared(repository, number, title, body),
  isDraft: false,
  headRefName: "fix/cache",
  reviewDecision: "REVIEW_REQUIRED",
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] },
});

const issue = (repository: string, number: number, title: string, body: string) => ({
  __typename: "Issue",
  ...shared(repository, number, title, body),
});

const searches = (nodes: Record<string, unknown[]>) => ({
  status: 200,
  body: {
    data: Object.fromEntries(
      [
        "reviewRequested",
        "assignedPullRequests",
        "authoredPullRequests",
        "assignedIssues",
        "authoredIssues",
      ].map((alias) => [alias, { nodes: nodes[alias] ?? [] }]),
    ),
  },
});

test("the Pull requests & issues page lists open GitHub work involving you in Project repositories, filters it, shows details and starts a thread from an issue", async () => {
  await runEffect(
    Effect.try({
      try: () => execFileSync("gh", ["--version"]),
      catch: () => new Error("The desktop test requires a real gh executable"),
    }),
  );

  const socketDirectory = await mkdtemp(path.join(tmpdir(), "chef-gh-"));
  const socket = path.join(socketDirectory, "api.sock");
  const queries: Record<string, string>[] = [];
  let respond = (): { status: number; body: unknown } =>
    searches({
      reviewRequested: [
        pullRequest(
          "ada/engine",
          12,
          "Fix cache invalidation",
          "## Why\n\nStale entries **survive** a reload.",
        ),
        pullRequest("someone/elsewhere", 3, "Not in any Project"),
      ],
      assignedIssues: [
        issue("ada/engine", 7, "Crash on empty config", "Steps:\n\n1. Delete config\n2. Launch"),
      ],
      authoredIssues: [
        issue("ada/engine", 7, "Crash on empty config", "Steps:\n\n1. Delete config\n2. Launch"),
      ],
    });

  const api = createServer(async (incoming, response) => {
    const chunks: Buffer[] = [];

    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    response.setHeader("content-type", "application/json");
    const { variables } = Schema.decodeUnknownSync(GraphQLRequest)(
      Buffer.concat(chunks).toString(),
    );

    queries.push(variables);
    const reply = respond();
    response.statusCode = reply.status;
    response.end(JSON.stringify(reply.body));
  });

  api.listen(socket);
  await once(api, "listening");

  await runEffect(
    Effect.tryPromise({
      try: () =>
        withDesktop(async (desktop) => {
          const engine = path.join(desktop.directory, "engine");
          await repository(engine, "git@github.com:ada/engine.git");
          const ghConfig = path.join(desktop.directory, "gh");
          await mkdir(ghConfig, { recursive: true });
          await writeFile(path.join(ghConfig, "config.yml"), `http_unix_socket: ${socket}\n`);
          await writeFile(
            path.join(ghConfig, "hosts.yml"),
            "github.com:\n  users:\n    ada:\n      oauth_token: gho_fixture\n  oauth_token: gho_fixture\n  user: ada\n",
          );

          const window = await desktop.launch();
          const created = await request(window, {
            type: "create-project",
            name: "Product",
            sources: [{ type: "local", path: engine }],
          });

          if (created.type !== "project-created") throw new Error("Expected Project creation");
          await desktop.resize(1280, 860);

          await window
            .getByRole("navigation", { name: "Main", exact: true })
            .getByRole("link", { name: "Pull requests & issues", exact: true })
            .click();

          const page = window.getByRole("region", { name: "Pull requests & issues" });
          const review = page.getByRole("region", { name: /Waiting on your review/ });
          const row = review.getByRole("button", { name: /Fix cache invalidation/ });

          await expect(row).toBeVisible();
          await expect(row).toContainText("ada/engine#12");
          await expect(row).toContainText("Checks failed");
          await expect(page.getByText("Not in any Project")).toHaveCount(0);
          await expect(page.getByText(/across 1 GitHub repository/)).toBeVisible();
          expect(queries[0]?.reviewRequested).toContain("review-requested:@me");
          expect(queries[0]?.assignedIssues).toContain("is:issue is:open");

          await window.keyboard.press("/");
          const filter = page.getByRole("searchbox", { name: /Filter by title/ });

          await expect(filter).toBeFocused();

          await filter.fill("nothing-like-this");

          await expect(page.getByText("Nothing matches “nothing-like-this”")).toBeVisible();

          await filter.fill("cache");
          await filter.press("ArrowDown");

          await expect(row).toBeFocused();

          await window.keyboard.press("Enter");
          const details = window.getByRole("complementary", { name: "Details" });

          await expect(
            details.getByRole("heading", { name: "Fix cache invalidation" }),
          ).toBeVisible();

          await expect(details.getByText("survive", { exact: true })).toBeVisible();
          await expect(details.getByRole("link", { name: "Open on GitHub" })).toHaveAttribute(
            "href",
            "https://github.com/ada/engine/12",
          );

          await expect(details.getByRole("link", { name: "Start a thread" })).toHaveCount(0);

          await desktop.screenshot(test.info().outputPath("pull-requests-details.png"));
          await window.keyboard.press("Escape");

          await expect(details).toHaveCount(0);
          await expect(row).toBeFocused();

          await filter.fill("");
          await page.getByRole("tab", { name: /Issues/ }).click();
          const issueRow = page.getByRole("button", { name: /Crash on empty config/ });

          await expect(issueRow).toHaveCount(1);
          await expect(page.getByRole("region", { name: /Assigned to you/ })).toContainText(
            "Crash on empty config",
          );

          await issueRow.click();
          await desktop.screenshot(test.info().outputPath("pull-requests-issue.png"));
          await details.getByRole("link", { name: "Start a thread" }).click();
          const composer = window.getByRole("combobox", { name: "Prompt" });

          await expect(composer).toContainText(
            "Work on GitHub issue ada/engine#7: Crash on empty config",
          );

          await expect(composer).toContainText("https://github.com/ada/engine/7");
          await expect(
            window.getByRole("combobox", { name: "Project", exact: true }),
          ).toContainText("Product");

          respond = () => ({ status: 401, body: { message: "Bad credentials" } });
          await window
            .getByRole("navigation", { name: "Main", exact: true })
            .getByRole("link", { name: "Pull requests & issues", exact: true })
            .click();

          await page.getByRole("button", { name: "Refresh pull requests and issues" }).click();

          await expect(
            page.getByText("Sign in with gh auth login --hostname github.com", { exact: false }),
          ).toBeVisible();

          await expect(page.getByRole("tab", { name: "Issues", exact: true })).toBeVisible();

          await desktop.screenshot(test.info().outputPath("pull-requests-sign-in.png"));
        }),
      catch: (cause) => cause,
    }).pipe(
      Effect.ensuring(
        Effect.promise(async () => {
          api.close();
          await rm(socketDirectory, { recursive: true, force: true });
        }),
      ),
    ),
  );
});
