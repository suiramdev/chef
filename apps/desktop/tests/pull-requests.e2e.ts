import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Effect, Schema } from "effect";
import type { Page } from "playwright";

import { runEffect } from "./effect-runner";
import { missionSidebar, openMissionTool } from "./mission-sidebar";
import { withModelDesktop } from "./model-fixture";

const Variables = Schema.Struct({
  owner: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  ref: Schema.optional(Schema.String),
  branch: Schema.optional(Schema.String),
  id: Schema.optional(Schema.String),
  after: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  body: Schema.optional(Schema.String),
  base: Schema.optional(Schema.String),
  method: Schema.optional(Schema.String),
  expected: Schema.optional(Schema.String),
});

type Variables = typeof Variables.Type;

const GraphQLRequest = Schema.fromJsonString(
  Schema.Struct({ query: Schema.String, variables: Variables }),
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

const check = (name: string, conclusion: string | null, detailsUrl: string) => ({
  __typename: "CheckRun",
  name,
  status: conclusion ? "COMPLETED" : "IN_PROGRESS",
  conclusion,
  detailsUrl,
});

function contexts(nodes: unknown[], endCursor: string | null) {
  return {
    commits: {
      nodes: [
        {
          commit: {
            statusCheckRollup: {
              contexts: { nodes, pageInfo: { hasNextPage: endCursor !== null, endCursor } },
            },
          },
        },
      ],
    },
  };
}

function pullRequest(
  number: number,
  state: "OPEN" | "CLOSED" | "MERGED",
  checks: unknown[],
  endCursor: string | null,
  fields: Partial<
    Record<"title" | "body" | "mergeable" | "mergeStateStatus" | "reviewDecision", string>
  > = {},
) {
  return {
    id: `PR_${number}`,
    number,
    title: `Fixture change ${number}`,
    body: "",
    url: `https://github.com/octo/engine/pull/${number}`,
    state,
    isDraft: false,
    baseRepository: {
      nameWithOwner: "octo/engine",
      mergeCommitAllowed: true,
      squashMergeAllowed: true,
      rebaseMergeAllowed: true,
    },
    baseRefName: "trunk",
    headRefName: "published",
    headRefOid: "c0ffee12",
    mergeable: "MERGEABLE",
    mergeStateStatus: "CLEAN",
    reviewDecision: null,
    additions: 12,
    deletions: 3,
    changedFiles: 2,
    ...contexts(checks, endCursor),
    ...fields,
  };
}

const forkFields = {
  nameWithOwner: "ada/engine",
  defaultBranchRef: { name: "main" },
  parent: { nameWithOwner: "octo/engine", defaultBranchRef: { name: "trunk" } },
};

const headReply = (open: unknown[], latest: unknown[]) => ({
  status: 200,
  body: {
    data: {
      repository: { ...forkFields, ref: { open: { nodes: open }, latest: { nodes: latest } } },
    },
  },
});

test("a Mission shows the GitHub pull request of its published branch and all its checks through the real gh, with explicit no-PR, sign-in, failure and missing-CLI states", async () => {
  test.setTimeout(120_000);
  await runEffect(
    Effect.try({
      try: () => execFileSync("gh", ["--version"]),
      catch: () => new Error("The desktop test requires a real gh executable"),
    }),
  );

  const socketDirectory = await mkdtemp(path.join(tmpdir(), "chef-gh-"));
  const socket = path.join(socketDirectory, "api.sock");
  const lookups: Variables[] = [];
  type Reply = { status: number; body: unknown };
  let respond: (variables: Variables) => Reply | Promise<Reply> = () => ({
    status: 500,
    body: {},
  });

  const api = createServer(async (incoming, response) => {
    const chunks: Buffer[] = [];

    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    response.setHeader("content-type", "application/json");

    if (incoming.url !== "/graphql") {
      response.statusCode = 404;
      response.end(JSON.stringify({ message: "Unknown fixture endpoint" }));

      return;
    }

    const { variables } = Schema.decodeUnknownSync(GraphQLRequest)(
      Buffer.concat(chunks).toString(),
    );

    lookups.push(variables);
    const reply = await respond(variables);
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
          const web = path.join(desktop.directory, "web");
          await repository(engine, "git@github.com:ada/engine.git");
          await repository(web, "https://git.example.test/ada/web.git");
          const ghConfig = path.join(desktop.directory, "gh");
          await mkdir(ghConfig, { recursive: true });
          await writeFile(path.join(ghConfig, "config.yml"), `http_unix_socket: ${socket}\n`);
          const hosts = path.join(ghConfig, "hosts.yml");
          const signIn =
            "github.com:\n  users:\n    ada:\n      oauth_token: gho_fixture\n  oauth_token: gho_fixture\n  user: ada\n";

          await writeFile(hosts, signIn);
          const launched = await fixture.launch();
          const { account } = launched;
          let { window } = launched;

          const created = await request(window, {
            type: "create-project",
            name: "Product",
            sources: [engine, web].map((item) => ({ type: "local", path: item })),
          });

          if (created.type !== "project-created") throw new Error("Expected Project creation");
          const project = created.snapshot.projects.find((item) => item.id === created.projectId);

          if (!project) throw new Error("Expected the registered Project");
          const started = await request(window, {
            type: "start-mission",
            projectId: project.id,
            agentAccountId: account.id,
            mode: "worktree",
            prompt: "Work in @engine and @web",
            context: {
              mentions: project.repositories.map((item) => {
                const start = "Work in @engine and @web".indexOf(`@${item.name}`);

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
            approvalMode: "ask",
          });

          if (started.type !== "mission-started") throw new Error("Expected a thread");
          let workspaces: ReadonlyArray<{
            repositoryId: string;
            branch: string | null;
            workspacePath: string;
          }> = [];

          let missionName = "";

          await expect
            .poll(async () => {
              const snapshot = await request(window, { type: "snapshot" });

              if (snapshot.type !== "snapshot") return undefined;
              const mission = snapshot.snapshot.missions.find(
                (item) => item.id === started.missionId,
              );

              workspaces = mission?.workspaces ?? [];
              missionName = mission?.name ?? "";

              return {
                workspaces: workspaces.length,
                activeRuns: snapshot.snapshot.activity.length,
              };
            })
            .toEqual({ workspaces: 2, activeRuns: 0 });

          const engineId = project.repositories.find((item) => item.name === "engine")?.id;
          const workspace = workspaces.find((item) => item.repositoryId === engineId);

          if (!workspace?.branch) throw new Error("Expected the engine worktree branch");
          const { branch } = workspace;
          git(workspace.workspacePath, "config", `branch.${branch}.remote`, "origin");
          git(workspace.workspacePath, "config", `branch.${branch}.merge`, "refs/heads/published");
          git(workspace.workspacePath, "config", "push.default", "upstream");

          for (const item of workspaces)
            await writeFile(path.join(item.workspacePath, "CHANGE.txt"), "Mission change\n");

          respond = (variables) =>
            variables.id === "PR_12"
              ? {
                  status: 200,
                  body: {
                    data: {
                      node: contexts(
                        [check("e2e", "FAILURE", "https://github.com/octo/engine/actions/runs/3")],
                        null,
                      ),
                    },
                  },
                }
              : headReply(
                  [
                    pullRequest(
                      12,
                      "OPEN",
                      [
                        check("build", "SUCCESS", "https://github.com/octo/engine/actions/runs/1"),
                        {
                          __typename: "StatusContext",
                          context: "lint",
                          state: "SUCCESS",
                          targetUrl: "https://ci.example.test/lint",
                        },
                        check("deploy", null, "javascript:alert(1)"),
                      ],
                      "page-2",
                      { reviewDecision: "REVIEW_REQUIRED" },
                    ),
                  ],
                  [pullRequest(13, "CLOSED", [], null)],
                );

          await window.evaluate((id) => {
            location.hash = `/missions/${id}`;
          }, started.missionId);

          const sidebarMission = window
            .getByRole("navigation", { name: "Main", exact: true })
            .getByRole("link", { name: missionName, exact: true });

          await expect(sidebarMission).toHaveAccessibleDescription(
            `${missionName} · Completed · Pull request open`,
          );

          const lookup = [
            { owner: "ada", name: "engine", ref: "refs/heads/published" },
            { id: "PR_12", after: "page-2" },
          ];

          expect(lookups).toEqual(lookup);

          await openMissionTool(window, "Changes");

          await expect.poll(() => lookups).toEqual([...lookup, ...lookup]);

          const section = window.getByRole("region", { name: "Pull requests", exact: true });
          const link = section.getByRole("link", { name: "#12 Fixture change 12", exact: true });

          await expect(link).toHaveAttribute("href", "https://github.com/octo/engine/pull/12");
          await expect(section.getByText("Open", { exact: true })).toBeVisible();

          await expect(sidebarMission).not.toContainText("#12");

          await sidebarMission.hover();

          const repositories = window.getByRole("list", { name: "Repositories", exact: true });

          await expect(repositories.getByRole("listitem")).toHaveCount(2);
          await expect(
            repositories.getByRole("link", { name: /^engine\s*#12 open/ }),
          ).toHaveAttribute("href", "https://github.com/octo/engine/pull/12");

          await expect(repositories.getByRole("link")).toHaveCount(1);
          await expect(
            repositories.getByRole("listitem").filter({ hasText: /^web/ }),
          ).toContainText("no PR yet");

          await expect(window.getByRole("list", { name: "To do" })).toHaveCount(0);

          await desktop.screenshot(
            path.join(test.info().outputDir, "sidebar-mission-hover-card.png"),
          );

          const sidebar = window.getByRole("navigation", { name: "Main", exact: true });
          const more = sidebar.getByRole("button", {
            name: "More actions for Missions",
            exact: true,
          });

          const byStatus = sidebar.getByRole("list", {
            name: "Missions by pull request status",
            exact: true,
          });

          const statusSection = (label: RegExp) =>
            byStatus
              .getByRole("listitem")
              .filter({ has: window.getByRole("button", { name: label }) });

          await more.click();
          await window.getByRole("menuitem", { name: "Sort by", exact: true }).click();
          await window
            .getByRole("menuitemradio", { name: "Pull request status", exact: true })
            .click();

          await expect(byStatus.getByRole("button", { name: /^Open/ })).toHaveAttribute(
            "aria-expanded",
            "true",
          );

          await expect(
            statusSection(/^Open/).getByRole("link", { name: missionName, exact: true }),
          ).toHaveAccessibleDescription(/^Product · /);

          await expect(byStatus.getByRole("button", { name: /^No pull request/ })).toHaveCount(0);

          await desktop.screenshot(
            path.join(test.info().outputDir, "sidebar-mission-pull-request.png"),
          );

          await expect(
            section.getByText(
              "This branch has no forge remote, so Chef can't look up its pull request.",
              { exact: true },
            ),
          ).toBeVisible();

          expect(lookups).toEqual([...lookup, ...lookup]);

          await expect(
            section.getByText("Checks: 1 failed · 1 pending · 2 passed", { exact: true }),
          ).toBeVisible();

          await expect(section.getByText(/^Conflicts with/)).toHaveCount(0);

          await section.getByRole("button", { name: "Details for #12", exact: true }).click();
          const details = window.getByRole("region", { name: "Pull request details", exact: true });
          const checks = details.getByRole("list", { name: "Checks for #12", exact: true });

          await expect(checks.getByRole("listitem")).toHaveText([
            /^build\s*Passed$/,
            /^lint\s*Passed$/,
            /^deploy\s*Pending$/,
            /^e2e\s*Failed$/,
          ]);

          await expect(checks.getByRole("link", { name: "lint", exact: true })).toHaveAttribute(
            "href",
            "https://ci.example.test/lint",
          );

          await expect(checks.getByRole("link", { name: "deploy" })).toHaveCount(0);
          await expect(details.getByText("No conflicts with trunk", { exact: true })).toBeVisible();
          await expect(
            details.getByRole("button", { name: "Refresh pull request", exact: true }),
          ).toBeEnabled();

          await desktop.screenshot(path.join(test.info().outputDir, "pull-request-details.png"));
          await window.getByRole("button", { name: "Back to Changes", exact: true }).click();

          const refresh = section.getByRole("button", {
            name: "Refresh pull request",
            exact: true,
          });

          const message = (text: string) => section.getByText(text, { exact: true });

          const capped = lookups.length;
          respond = (variables) =>
            variables.id
              ? { status: 200, body: { data: { node: contexts([], `page-${lookups.length}`) } } }
              : headReply([pullRequest(12, "OPEN", [], "page-1")], []);

          await refresh.click();

          await expect(
            message(
              "This pull request has too many checks to show completely. Open it on GitHub to review them.",
            ),
          ).toBeVisible();

          await expect(link).toHaveCount(0);
          expect(lookups.length - capped).toBe(20);

          git(workspace.workspacePath, "config", `branch.${branch}.merge`, "refs/heads/main");
          git(workspace.workspacePath, "config", "push.default", "current");
          const deletedHead = (nodes: unknown[]) => ({
            status: 200,
            body: {
              data: {
                repository: {
                  nameWithOwner: "ada/engine",
                  pullRequests: { nodes: [] },
                  parent: { pullRequests: { nodes } },
                },
              },
            },
          });

          const branchPullRequest = (number: number, owner: string, createdAt: string) => ({
            ...pullRequest(number, "MERGED", [], null),
            headRefName: branch,
            createdAt,
            headRepository: { nameWithOwner: `${owner}/engine` },
          });

          respond = (variables) =>
            variables.branch
              ? deletedHead([
                  branchPullRequest(16, "grace", "2025-03-01T00:00:00Z"),
                  branchPullRequest(15, "ada", "2025-02-01T00:00:00Z"),
                  branchPullRequest(14, "ada", "2025-01-01T00:00:00Z"),
                ])
              : { status: 200, body: { data: { repository: { ...forkFields, ref: null } } } };

          await refresh.click();

          await expect(
            section.getByRole("link", { name: "#15 Fixture change 15", exact: true }),
          ).toHaveAttribute("href", "https://github.com/octo/engine/pull/15");

          await expect(section.getByText("Merged", { exact: true })).toBeVisible();
          expect(lookups.slice(-2)).toEqual([
            { owner: "ada", name: "engine", ref: `refs/heads/${branch}` },
            { owner: "ada", name: "engine", branch },
          ]);

          respond = (variables) =>
            variables.branch
              ? deletedHead([branchPullRequest(16, "grace", "2025-03-01T00:00:00Z")])
              : { status: 200, body: { data: { repository: { ...forkFields, ref: null } } } };

          await refresh.click();

          await expect(message("No pull request on GitHub yet.")).toBeVisible();
          await expect(
            statusSection(/^No pull request/).getByRole("link", {
              name: missionName,
              exact: true,
            }),
          ).toBeVisible();

          await expect(byStatus.getByRole("button", { name: /^Open/ })).toHaveCount(0);

          await more.click();
          await window.getByRole("menuitem", { name: "Sort by", exact: true }).click();
          await window.getByRole("menuitemradio", { name: "Project", exact: true }).click();

          await expect(link).toHaveCount(0);
          expect(lookups.at(-1)).toEqual({ owner: "ada", name: "engine", branch });

          respond = () => ({
            status: 200,
            body: {
              data: { repository: null },
              errors: [{ type: "NOT_FOUND", message: "Could not resolve to a Repository" }],
            },
          });

          await refresh.click();

          await expect(
            message(
              "GitHub can't find ada/engine with your gh sign-in. Check the remote and your access, then refresh.",
            ),
          ).toBeVisible();

          respond = () => ({ status: 502, body: { message: "Bad gateway" } });
          await refresh.click();

          await expect(
            message(
              "Couldn't load pull requests for ada/engine. Check your connection, then refresh.",
            ),
          ).toBeVisible();

          await rm(hosts);
          const before = lookups.length;
          await refresh.click();

          await expect(
            message("Sign in with gh auth login --hostname github.com to see pull requests."),
          ).toBeVisible();

          expect(lookups).toHaveLength(before);

          await writeFile(hosts, signIn);
          const moved = `${workspace.workspacePath}-moved`;
          await rename(workspace.workspacePath, moved);
          await symlink(engine, workspace.workspacePath, "dir");
          await refresh.click();

          await expect(
            message("This Mission checkout has moved. Restore its original path, then refresh."),
          ).toBeVisible();

          expect(lookups).toHaveLength(before);

          await rm(workspace.workspacePath);
          await rename(moved, workspace.workspacePath);

          let current = pullRequest(
            12,
            "OPEN",
            [check("build", "SUCCESS", "https://github.com/octo/engine/actions/runs/1")],
            null,
            { mergeable: "CONFLICTING", mergeStateStatus: "DIRTY" },
          );

          const payload = (mutation: string) => ({
            status: 200,
            body: { data: { [mutation]: { pullRequest: current } } },
          });

          respond = (variables) => {
            if (variables.method !== undefined) {
              current = { ...current, state: "MERGED" };

              return payload("mergePullRequest");
            }

            if (variables.title !== undefined) {
              current = {
                ...current,
                title: variables.title,
                body: variables.body ?? "",
                baseRefName: variables.base ?? current.baseRefName,
                mergeable: "MERGEABLE",
                mergeStateStatus: "CLEAN",
              };

              return payload("updatePullRequest");
            }

            return variables.owner === "octo"
              ? {
                  status: 200,
                  body: {
                    data: {
                      repository: {
                        defaultBranchRef: { name: "trunk" },
                        refs: { nodes: [{ name: "release" }, { name: "trunk" }] },
                      },
                    },
                  },
                }
              : headReply([current], []);
          };

          await refresh.click();

          await expect(message("Conflicts with trunk")).toBeVisible();

          await desktop.screenshot(path.join(test.info().outputDir, "pull-request-conflict.png"));

          await section.getByRole("button", { name: "Details for #12", exact: true }).click();

          await expect(details.getByText("Conflicts with trunk", { exact: true })).toBeVisible();
          await expect(
            details.getByRole("button", { name: "Merge pull request", exact: true }),
          ).toBeDisabled();

          await details.getByRole("button", { name: "Fix conflicts", exact: true }).click();

          await expect(
            window
              .getByRole("log", { name: "Messages", exact: true })
              .getByText(
                "Merge the latest octo/engine's trunk into published, resolve every conflict",
              ),
          ).toBeVisible();

          await expect
            .poll(async () => {
              const snapshot = await request(window, { type: "snapshot" });

              return snapshot.type === "snapshot" ? snapshot.snapshot.activity.length : undefined;
            })
            .toBe(0);

          await openMissionTool(window, "Changes");

          await section.getByRole("button", { name: "Details for #12", exact: true }).click();
          await details.getByRole("button", { name: "Edit", exact: true }).click();
          const dialog = window.getByRole("dialog", { name: "Edit pull request #12", exact: true });
          const title = dialog.getByLabel("Title", { exact: true });
          const description = dialog.getByLabel("Description", { exact: true });
          const base = dialog.getByRole("combobox", { name: "Base branch", exact: true });

          await expect(title).toHaveValue("Fixture change 12");
          await expect(base).toBeEnabled();

          await title.fill("Ship the engine");
          await description.fill("Adds ");
          await description.press("End");
          await description.press("ControlOrMeta+b");
          await description.pressSequentially("the engine");

          await expect(description).toHaveValue("Adds **the engine**");

          await dialog.getByRole("tab", { name: "Preview", exact: true }).click();

          await expect(dialog.locator("strong", { hasText: "the engine" })).toBeVisible();

          await base.fill("rel");
          await dialog.page().getByRole("option", { name: "release", exact: true }).click();
          await desktop.screenshot(path.join(test.info().outputDir, "pull-request-edit.png"));
          await dialog.getByRole("button", { name: "Save changes", exact: true }).click();

          await expect(dialog).toHaveCount(0);
          await expect(
            details.getByRole("heading", { name: "Ship the engine", exact: true }),
          ).toBeVisible();

          await expect(details.getByText("octo/engine:release", { exact: true })).toBeVisible();
          await expect(
            details.getByText("No conflicts with release", { exact: true }),
          ).toBeVisible();

          expect(lookups.filter((variables) => variables.title !== undefined)).toEqual([
            {
              id: "PR_12",
              title: "Ship the engine",
              body: "Adds **the engine**",
              base: "release",
            },
          ]);

          await details.getByRole("button", { name: "Merge pull request", exact: true }).click();
          const confirm = window.getByRole("alertdialog", {
            name: "Merge #12 into release?",
            exact: true,
          });

          await expect(confirm.getByRole("radio", { name: "Squash and merge" })).toBeChecked();

          await confirm.getByRole("radio", { name: "Create a merge commit" }).click();
          await confirm.getByRole("button", { name: "Create a merge commit", exact: true }).click();

          await expect(confirm).toHaveCount(0);
          await expect(details.getByText("Merged", { exact: true })).toBeVisible();
          await expect(
            details.getByRole("button", { name: "Merge pull request", exact: true }),
          ).toHaveCount(0);

          expect(lookups.filter((variables) => variables.method !== undefined)).toEqual([
            { id: "PR_12", method: "MERGE", expected: "c0ffee12" },
          ]);

          const mergedStatus = /Pull request merged$/;

          await expect(sidebarMission).toHaveAccessibleDescription(mergedStatus);

          const lookupStarted = Promise.withResolvers<void>();
          const lookupReleased = Promise.withResolvers<void>();
          respond = async () => {
            lookupStarted.resolve();
            await lookupReleased.promise;

            return { status: 502, body: { message: "Bad gateway" } };
          };

          await details.getByRole("button", { name: "Refresh pull request", exact: true }).click();
          await lookupStarted.promise;
          await desktop.stopDaemon();

          await expect(
            window.getByRole("region", { name: "Service connection", exact: true }),
          ).toBeVisible();

          await expect(sidebarMission).toHaveAccessibleDescription(mergedStatus);

          await desktop.screenshot(
            path.join(test.info().outputDir, "sidebar-pull-request-after-failed-refresh.png"),
          );

          lookupReleased.resolve();
          await desktop.close();
          await desktop.stopDaemon();
          const offline = lookups.length;
          const withoutGh = path.join(desktop.directory, "without-gh");
          await mkdir(withoutGh);
          await symlink(process.execPath, path.join(withoutGh, "node"));

          for (const command of ["git", "ps"]) {
            const executable = execFileSync("/bin/sh", ["-c", `command -v ${command}`], {
              encoding: "utf8",
            }).trim();

            await symlink(executable, path.join(withoutGh, command));
          }

          ({ window } = await fixture.launch({
            PATH: withoutGh,
            CHEF_NODE_EXECUTABLE: process.execPath,
          }));

          await window.evaluate((id) => {
            location.hash = `/missions/${id}`;
          }, started.missionId);

          await openMissionTool(window, "Changes");

          await expect(
            missionSidebar(window)
              .getByText("Install GitHub CLI (gh) to see pull requests.", { exact: true })
              .first(),
          ).toBeVisible();

          expect(lookups).toHaveLength(offline);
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
