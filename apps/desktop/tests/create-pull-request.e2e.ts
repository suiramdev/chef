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

import { runEffect } from "./effect-runner";
import { openMissionTool } from "./mission-sidebar";
import { withModelDesktop } from "./model-fixture";

const GraphQLRequest = Schema.fromJsonString(
  Schema.Struct({
    query: Schema.String,
    variables: Schema.Record(Schema.String, Schema.String),
  }),
);

type GraphQLRequest = typeof GraphQLRequest.Type;

function git(repository: string, ...args: string[]) {
  return execFileSync("git", ["-C", repository, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  }).trim();
}

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

const createdPullRequest = {
  id: "PR_21",
  number: 21,
  title: "Ship engine",
  body: "Adds the engine.",
  url: "https://github.com/octo/engine/pull/21",
  state: "OPEN",
  isDraft: false,
  baseRepository: {
    nameWithOwner: "octo/engine",
    mergeCommitAllowed: true,
    squashMergeAllowed: true,
    rebaseMergeAllowed: false,
  },
  baseRefName: "trunk",
  headRefName: "feature",
  headRefOid: "c0ffee",
  mergeable: "UNKNOWN",
  mergeStateStatus: "UNKNOWN",
  reviewDecision: null,
  additions: 1,
  deletions: 0,
  changedFiles: 1,
};

test("a Mission creates its branch's GitHub pull request through the real gh, pushing to the fork and targeting its parent, without inventing one on failure", async () => {
  await runEffect(
    Effect.try({
      try: () => execFileSync("gh", ["--version"]),
      catch: () => new Error("The desktop test requires a real gh executable"),
    }),
  );

  const socketDirectory = await mkdtemp(path.join(tmpdir(), "chef-gh-"));
  const socket = path.join(socketDirectory, "api.sock");
  const requests: GraphQLRequest[] = [];
  let mutation: () => { status: number; body: unknown } = () => ({ status: 500, body: {} });
  let defaultBranch: string | null = null;
  const api = createServer(async (incoming, response) => {
    const chunks: Buffer[] = [];

    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    response.setHeader("content-type", "application/json");
    const graphql = Schema.decodeUnknownSync(GraphQLRequest)(Buffer.concat(chunks).toString());
    requests.push(graphql);
    const reply = graphql.query.includes("createPullRequest")
      ? mutation()
      : graphql.query.includes("pullRequests(headRefName")
        ? {
            status: 200,
            body: {
              data: {
                repository: {
                  nameWithOwner: "ada/engine",
                  pullRequests: { nodes: [] },
                  parent: defaultBranch ? null : { pullRequests: { nodes: [] } },
                },
              },
            },
          }
        : graphql.query.includes("node(id")
          ? { status: 502, body: { message: "Bad gateway" } }
          : graphql.query.includes("ref(qualifiedName")
            ? {
                status: 200,
                body: {
                  data: {
                    repository: {
                      nameWithOwner: "ada/engine",
                      defaultBranchRef: { name: defaultBranch ?? "main" },
                      parent: defaultBranch
                        ? null
                        : { nameWithOwner: "octo/engine", defaultBranchRef: { name: "trunk" } },
                      ref: null,
                    },
                  },
                },
              }
            : {
                status: 200,
                body: {
                  data: {
                    repository: {
                      id: "R_ada",
                      defaultBranchRef: { name: defaultBranch ?? "main" },
                      parent: defaultBranch
                        ? null
                        : {
                            id: "R_octo",
                            nameWithOwner: "octo/engine",
                            defaultBranchRef: { name: "trunk" },
                          },
                    },
                  },
                },
              };

    response.statusCode = reply.status;
    response.end(JSON.stringify(reply.body));
  });

  api.listen(socket);
  await once(api, "listening");

  await runEffect(
    Effect.tryPromise({
      try: () =>
        withModelDesktop(async (desktop, fixture) => {
          const engine = path.join(desktop.directory, "engine");
          const published = path.join(desktop.directory, "published.git");
          execFileSync("git", ["init", "--initial-branch=main", engine]);
          execFileSync("git", ["init", "--bare", published]);
          await writeFile(path.join(engine, "README.txt"), "Committed content\n");
          git(engine, "add", "README.txt");
          git(
            engine,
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

          git(engine, "remote", "add", "origin", "git@github.com:ada/engine.git");
          git(engine, "config", `url.${published}.pushInsteadOf`, "git@github.com:ada/engine.git");
          const ghConfig = path.join(desktop.directory, "gh");
          await mkdir(ghConfig, { recursive: true });
          await writeFile(path.join(ghConfig, "config.yml"), `http_unix_socket: ${socket}\n`);
          const hosts = path.join(ghConfig, "hosts.yml");
          const signIn =
            "github.com:\n  users:\n    ada:\n      oauth_token: gho_fixture\n  oauth_token: gho_fixture\n  user: ada\n";

          await writeFile(hosts, signIn);
          const { window, account } = await fixture.launch();

          const created = await request(window, {
            type: "create-project",
            name: "Product",
            sources: [{ type: "local", path: engine }],
          });

          if (created.type !== "project-created") throw new Error("Expected Project creation");
          const repositoryId = created.snapshot.projects.find(
            (item) => item.id === created.projectId,
          )?.repositories[0]?.id;

          if (!repositoryId) throw new Error("Expected the registered Repository");
          const started = await request(window, {
            type: "start-mission",
            projectId: created.projectId,
            agentAccountId: account.id,
            mode: "worktree",
            prompt: "Work in @engine",
            context: {
              mentions: [{ start: 8, end: 15, target: { type: "repository", repositoryId } }],
              attachmentIds: [],
            },
            model: null,
            effort: null,
            approvalMode: "ask",
          });

          if (started.type !== "mission-started") throw new Error("Expected a thread");
          let branch: string | null | undefined;
          let workspacePath = "";

          await expect
            .poll(async () => {
              const snapshot = await request(window, { type: "snapshot" });
              const workspace =
                snapshot.type === "snapshot"
                  ? snapshot.snapshot.missions.find((item) => item.id === started.missionId)
                      ?.workspaces[0]
                  : undefined;

              branch = workspace?.branch;
              workspacePath = workspace?.workspacePath ?? "";

              return snapshot.type === "snapshot" && snapshot.snapshot.activity.length === 0
                ? branch
                : undefined;
            })
            .toBeTruthy();

          defaultBranch = branch ?? null;

          const changed = async () => {
            const reply = await request(window, {
              type: "mission-pull-requests",
              missionId: started.missionId,
            });

            if (reply.type !== "mission-pull-requests") throw new Error("Expected pull requests");

            return reply.pullRequests.map((entry) => entry.changed);
          };

          expect(await changed()).toEqual([false]);

          await window.evaluate((id) => {
            location.hash = `/missions/${id}`;
          }, started.missionId);

          await expect(
            window.getByRole("region", { name: "Mission conversation", exact: true }),
          ).toBeVisible();

          await openMissionTool(window, "Changes");

          await expect(
            window.getByRole("region", { name: "Pull request", exact: true }),
          ).toHaveCount(0);

          await writeFile(path.join(workspacePath, "CHANGE.txt"), "Mission change\n");

          expect(await changed()).toEqual([true]);

          git(workspacePath, "add", "CHANGE.txt");
          git(
            workspacePath,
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
            "Mission change",
          );

          expect(await changed()).toEqual([true]);

          await window.evaluate(() => {
            location.hash = "/";
          });

          await window.evaluate((id) => {
            location.hash = `/missions/${id}`;
          }, started.missionId);

          await openMissionTool(window, "Changes");

          const section = window.getByRole("region", { name: "Pull request", exact: true });

          await expect(
            section.getByText(
              `This branch is published as ada/engine's default branch ${branch}. Create a separate branch for this work, then create its pull request.`,
              { exact: true },
            ),
          ).toBeVisible();

          await expect(section.getByRole("button", { name: "Create pull request" })).toHaveCount(0);

          const refused = await request(window, {
            type: "create-pull-request",
            missionId: started.missionId,
            repositoryId,
            title: "Ship engine",
            body: "",
          });

          expect(refused).toMatchObject({
            type: "error",
            message: `${branch} is published to ada/engine's base branch ${branch}. Create a separate branch for this work, then create its pull request.`,
          });

          expect(requests.some((item) => item.query.includes("createPullRequest"))).toBe(false);
          expect(() => git(published, "rev-parse", "--verify", `refs/heads/${branch}`)).toThrow();

          defaultBranch = null;
          await section.getByRole("button", { name: "Refresh pull request", exact: true }).click();

          await expect(
            section.getByText("No pull request on GitHub yet.", { exact: true }),
          ).toBeVisible();

          await section.getByRole("button", { name: "Create pull request", exact: true }).click();
          const form = section.getByRole("form", { name: "Create pull request", exact: true });
          const title = form.getByLabel("Title", { exact: true });
          const submit = form.getByRole("button", { name: "Create pull request", exact: true });

          await expect(
            form.getByText(
              `Creating publishes this branch's current commits to ada/engine:${branch} with your Git credentials, then opens a pull request into octo/engine:trunk with gh.`,
              { exact: true },
            ),
          ).toBeVisible();

          const publishedHead = () =>
            Effect.runSync(
              Effect.try(() => git(published, "rev-parse", `refs/heads/${branch}`)).pipe(
                Effect.orElseSucceed(() => null),
              ),
            );

          await expect(title).toBeFocused();
          await expect(title).not.toHaveValue("");

          await title.fill(" ");
          await submit.click();

          await expect(
            form.getByText("Enter a pull request title of 256 characters or fewer.", {
              exact: true,
            }),
          ).toBeVisible();

          await expect(title).toBeFocused();

          await title.fill("Ship engine");
          const description = form.getByLabel("Description", { exact: true });
          await description.fill("x".repeat(8001));
          await submit.click();

          await expect(
            form.getByText("Shorten the description to 8,000 characters or fewer.", {
              exact: true,
            }),
          ).toBeVisible();

          await expect(description).toBeFocused();

          expect(
            await request(window, {
              type: "create-pull-request",
              missionId: started.missionId,
              repositoryId,
              title: "Ship engine",
              body: "x".repeat(8001),
            }),
          ).toMatchObject({
            type: "error",
            field: "body",
            message: "Shorten the description to 8,000 characters or fewer.",
          });

          await description.fill("Adds the engine.");
          const asked = requests.length;
          await rm(hosts);
          await submit.click();

          await expect(
            form.getByText(
              "Sign in with gh auth login --hostname github.com to create pull requests.",
              {
                exact: true,
              },
            ),
          ).toBeVisible();

          expect(requests).toHaveLength(asked);
          expect(publishedHead()).toBeNull();

          await writeFile(hosts, signIn);
          mutation = () => ({
            status: 200,
            body: {
              data: { createPullRequest: null },
              errors: [
                { type: "UNPROCESSABLE", message: "A pull request already exists for ada:x." },
              ],
            },
          });

          await submit.click();

          await expect(
            form.getByText("A pull request already exists for this branch. Refresh to see it.", {
              exact: true,
            }),
          ).toBeVisible();

          await expect(title).toHaveValue("Ship engine");
          await expect(section.getByRole("link")).toHaveCount(0);
          expect(publishedHead()).toBe(git(workspacePath, "rev-parse", "HEAD"));

          mutation = () => ({
            status: 200,
            body: { data: { createPullRequest: { pullRequest: createdPullRequest } } },
          });

          await submit.click();

          await expect(
            section.getByRole("link", { name: "#21 Ship engine", exact: true }),
          ).toHaveAttribute("href", "https://github.com/octo/engine/pull/21");

          await expect(
            window.getByText("Pull request #21 created.", { exact: true }),
          ).toBeAttached();

          await expect(form).toHaveCount(0);
          await expect(
            section.getByText("Checks load when you refresh the pull request.", { exact: true }),
          ).toBeVisible();

          expect(requests.some((item) => item.query.includes("node(id"))).toBe(false);

          expect(
            requests.filter((item) => item.query.includes("createPullRequest")).at(-1)?.variables,
          ).toEqual({
            repositoryId: "R_octo",
            baseRefName: "trunk",
            headRefName: branch,
            headRepositoryId: "R_ada",
            title: "Ship engine",
            body: "Adds the engine.",
          });
        }),
      catch: (error) => error,
    }).pipe(
      Effect.ensuring(
        Effect.promise(async () => {
          api.closeAllConnections();
          await new Promise<void>((resolve, reject) =>
            api.close((error) => (error ? reject(error) : resolve())),
          );

          await rm(socketDirectory, { recursive: true, force: true });
        }),
      ),
    ),
  );
});
