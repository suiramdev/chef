import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Schema } from "effect";
import type { Page } from "playwright";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";

const GraphQLRequest = Schema.parseJson(
  Schema.Struct({
    query: Schema.String,
    variables: Schema.Struct({ owner: Schema.String, name: Schema.String, branch: Schema.String }),
  }),
);

function git(repository: string, ...args: string[]) {
  return execFileSync("git", ["-C", repository, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  }).trim();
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

function pullRequest(
  number: number,
  state: "OPEN" | "CLOSED" | "MERGED",
  owner: string,
  contexts: unknown[] = [],
) {
  return {
    number,
    title: `Fixture change ${number}`,
    url: `https://github.com/ada/engine/pull/${number}`,
    state,
    isDraft: false,
    headRepositoryOwner: { login: owner },
    commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: contexts } } } }] },
  };
}

test("a Thread shows its branch's GitHub pull request and checks through the real gh, with explicit no-PR, sign-in and failure states", async () => {
  try {
    execFileSync("gh", ["--version"]);
  } catch {
    throw new Error("The desktop test requires a real gh executable");
  }

  // gh sends its GitHub API requests over this socket as plain HTTP: no network, no real account.
  const socketDirectory = await mkdtemp(path.join(tmpdir(), "chef-gh-"));
  const socket = path.join(socketDirectory, "api.sock");
  const lookups: Array<typeof GraphQLRequest.Type.variables> = [];
  let reply: { status: number; body: unknown } = { status: 200, body: {} };
  const api = createServer(async (incoming, response) => {
    const chunks: Buffer[] = [];

    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString();
    response.setHeader("content-type", "application/json");

    if (incoming.url !== "/graphql") {
      response.statusCode = 404;
      response.end(JSON.stringify({ message: "Unknown fixture endpoint" }));

      return;
    }

    lookups.push(Schema.decodeUnknownSync(GraphQLRequest)(body).variables);
    response.statusCode = reply.status;
    response.end(JSON.stringify(reply.body));
  });

  api.listen(socket);
  await once(api, "listening");

  try {
    await withDesktop(async (desktop) => {
      const engine = path.join(desktop.directory, "engine");
      const web = path.join(desktop.directory, "web");
      await repository(engine, "git@github.com:ada/engine.git");
      await repository(web, "https://gitlab.example.test/ada/web.git");
      const ghConfig = path.join(desktop.directory, "gh");
      execFileSync("mkdir", ["-p", ghConfig]);
      await writeFile(path.join(ghConfig, "config.yml"), `http_unix_socket: ${socket}\n`);
      const hosts = path.join(ghConfig, "hosts.yml");
      await writeFile(
        hosts,
        "github.com:\n  users:\n    ada:\n      oauth_token: gho_fixture\n  oauth_token: gho_fixture\n  user: ada\n",
      );

      const fixture = await installClaudeFixture(desktop.directory);
      const window = await desktop.launch({
        PATH: fixture.binDirectory + path.delimiter + process.env.PATH,
        CHEF_FIXTURE_LOG_FILE: fixture.logFile,
      });

      const created = await request(window, {
        type: "create-project",
        name: "Product",
        sources: [engine, web].map((item) => ({ type: "local", path: item })),
      });

      if (created.type !== "project-created") throw new Error("Expected Project creation");
      const project = created.snapshot.projects.find((item) => item.id === created.projectId);

      if (!project) throw new Error("Expected the registered Project");

      const started = await request(window, {
        type: "start-conversation",
        projectId: project.id,
        harnessId: "claude",
        mode: "worktree",
        prompt: "Work in @engine and @web",
        repositoryIds: project.repositories.map((item) => item.id),
      });

      if (started.type !== "conversation-started") throw new Error("Expected a conversation");
      let workspaces: ReadonlyArray<{ repositoryId: string; branch: string | null }> = [];

      await expect
        .poll(async () => {
          const snapshot = await request(window, { type: "snapshot" });

          workspaces =
            snapshot.type === "snapshot"
              ? (snapshot.snapshot.threads.find((item) => item.id === started.threadId)
                  ?.workspaces ?? [])
              : [];

          return workspaces.length;
        })
        .toBe(2);

      const engineId = project.repositories.find((item) => item.name === "engine")?.id;
      const branch = workspaces.find((item) => item.repositoryId === engineId)?.branch;

      if (!branch) throw new Error("Expected the engine worktree branch");

      // A newer closed pull request and a fork's open one with the same branch name must not win.
      reply = {
        status: 200,
        body: {
          data: {
            repository: {
              pullRequests: {
                nodes: [
                  pullRequest(14, "OPEN", "mallory"),
                  pullRequest(13, "CLOSED", "ada"),
                  pullRequest(12, "OPEN", "ada", [
                    {
                      __typename: "CheckRun",
                      name: "build",
                      status: "COMPLETED",
                      conclusion: "SUCCESS",
                      detailsUrl: "https://github.com/ada/engine/actions/runs/1",
                    },
                    {
                      __typename: "StatusContext",
                      context: "lint",
                      state: "FAILURE",
                      targetUrl: "https://ci.example.test/lint",
                    },
                    {
                      __typename: "CheckRun",
                      name: "deploy",
                      status: "IN_PROGRESS",
                      conclusion: null,
                      detailsUrl: "javascript:alert(1)",
                    },
                  ]),
                ],
              },
            },
          },
        },
      };

      await window.evaluate((id) => {
        location.hash = `/threads/${id}`;
      }, started.threadId);

      const section = window.getByRole("region", { name: "Pull requests", exact: true });
      const link = section.getByRole("link", { name: "#12 Fixture change 12", exact: true });

      await expect(link).toHaveAttribute("href", "https://github.com/ada/engine/pull/12");
      await expect(section.getByText("Open", { exact: true })).toBeVisible();
      await expect(
        section.getByText(
          "This branch has no GitHub remote, so Chef can't look up its pull request.",
          {
            exact: true,
          },
        ),
      ).toBeVisible();

      // The target repository and head come from the worktree's remote and branch, not gh's guess.
      expect(lookups.at(-1)).toEqual({ owner: "ada", name: "engine", branch });
      expect(lookups).toHaveLength(1);

      await section
        .getByRole("button", { name: "Checks: 1 failed · 1 pending · 1 passed", exact: true })
        .click();

      const checks = section.getByRole("list", { name: "Checks for #12", exact: true });

      await expect(checks.getByRole("listitem")).toHaveText([
        /^build\s*Passed$/,
        /^lint\s*Failed$/,
        /^deploy\s*Pending$/,
      ]);

      await expect(checks.getByRole("link", { name: "lint", exact: true })).toHaveAttribute(
        "href",
        "https://ci.example.test/lint",
      );

      await expect(checks.getByRole("link", { name: "deploy" })).toHaveCount(0);

      const refresh = section.getByRole("button", { name: "Refresh pull request", exact: true });
      reply = { status: 200, body: { data: { repository: { pullRequests: { nodes: [] } } } } };
      await refresh.click();

      await expect(
        section.getByText(`No pull request for ${branch} on GitHub.`, { exact: true }),
      ).toBeVisible();

      reply = { status: 502, body: { message: "Bad gateway" } };
      await refresh.click();

      await expect(
        section.getByText(
          "Couldn't load pull requests for ada/engine. Check your connection, then refresh.",
          { exact: true },
        ),
      ).toBeVisible();

      await rm(hosts);
      const before = lookups.length;
      await refresh.click();

      await expect(
        section.getByText(
          "Sign in with gh auth login --hostname github.com to see pull requests.",
          { exact: true },
        ),
      ).toBeVisible();

      // Without a sign-in, gh stops before any request: Chef never supplies credentials itself.
      expect(lookups).toHaveLength(before);
      await expect(link).toHaveCount(0);
    });
  } finally {
    api.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      api.close((error) => (error ? reject(error) : resolve())),
    );

    await rm(socketDirectory, { recursive: true, force: true });
  }
});
