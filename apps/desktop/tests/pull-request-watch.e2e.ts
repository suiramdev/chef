import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { missionSidebar, openMissionTool } from "./mission-sidebar";
import { createTeam, withModelDesktop } from "./model-fixture";
import { lastUserText } from "./model-server";
import { openAgentWork } from "./thinking";

function git(repository: string, ...args: string[]) {
  return execFileSync("git", ["-C", repository, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  }).trim();
}

async function repository(directory: string) {
  execFileSync("git", ["init", "--initial-branch=main", directory]);
  await writeFile(path.join(directory, "README.txt"), "Pantry\n");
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

  git(directory, "remote", "add", "origin", "git@github.com:octo/pantry.git");
}

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

const watchedPullRequest = {
  id: "PR_7",
  number: 7,
  title: "Stock the pantry",
  body: "",
  url: "https://github.com/octo/pantry/pull/7",
  state: "OPEN",
  isDraft: false,
  baseRepository: {
    nameWithOwner: "octo/pantry",
    mergeCommitAllowed: true,
    squashMergeAllowed: true,
    rebaseMergeAllowed: true,
  },
  baseRefName: "main",
  headRefName: "main",
  headRefOid: "c0ffee12",
  mergeable: "MERGEABLE",
  mergeStateStatus: "UNSTABLE",
  reviewDecision: null,
  additions: 3,
  deletions: 1,
  changedFiles: 1,
  commits: {
    nodes: [
      {
        commit: {
          statusCheckRollup: {
            contexts: {
              nodes: [
                {
                  __typename: "CheckRun",
                  name: "test",
                  status: "COMPLETED",
                  conclusion: "FAILURE",
                  detailsUrl: "https://github.com/octo/pantry/actions/runs/9",
                },
              ],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      },
    ],
  },
  reviews: { nodes: [] },
  reviewThreads: { nodes: [] },
};

test("with Watch pull requests on, a failing check wakes the mission's owner, shown in the mission with its watch status", async () => {
  test.setTimeout(240_000);

  const socketDirectory = await mkdtemp(path.join(tmpdir(), "chef-gh-watch-"));
  const socket = path.join(socketDirectory, "api.sock");
  let watchQueries = 0;

  const api = createServer(async (incoming, response) => {
    const chunks: Buffer[] = [];

    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    response.setHeader("content-type", "application/json");

    if (incoming.url !== "/graphql") {
      response.statusCode = 404;
      response.end(JSON.stringify({ message: "Unknown fixture endpoint" }));

      return;
    }

    if (Buffer.concat(chunks).toString().includes("reviewThreads")) watchQueries += 1;
    response.statusCode = 200;
    response.end(
      JSON.stringify({
        data: {
          repository: {
            nameWithOwner: "octo/pantry",
            defaultBranchRef: { name: "main" },
            parent: null,
            ref: { open: { nodes: [watchedPullRequest] }, latest: { nodes: [watchedPullRequest] } },
          },
        },
      }),
    );
  });

  api.listen(socket);
  await once(api, "listening");

  try {
    await withModelDesktop(async (desktop, fixture) => {
      const pantry = path.join(desktop.directory, "pantry");
      await repository(pantry);
      const ghConfig = path.join(desktop.directory, "gh");
      await mkdir(ghConfig, { recursive: true });
      await writeFile(path.join(ghConfig, "config.yml"), `http_unix_socket: ${socket}\n`);
      await writeFile(
        path.join(ghConfig, "hosts.yml"),
        "github.com:\n  users:\n    ada:\n      oauth_token: gho_fixture\n  oauth_token: gho_fixture\n  user: ada\n",
      );

      fixture.server.script("fixture:pantry", () => ({ text: "The pantry is stocked." }));
      fixture.server.script(
        (sent) =>
          sent.kind === "conversation" && lastUserText(sent).includes("Chef watches pull request"),
        () => ({ text: "Fixing the failing test." }),
      );

      const { window, account } = await fixture.launch({
        CHEF_PULL_REQUEST_WATCH_INTERVAL_MS: "1000",
      });

      await createTeam(window);

      await window.emulateMedia({ reducedMotion: "reduce" });

      const created = await request(window, {
        type: "create-project",
        name: "Pantry",
        sources: [{ type: "local", path: pantry }],
      });

      if (created.type !== "project-created") throw new Error("Expected a Project");
      const dev = created.snapshot.bots.find((bot) => bot.name === "Dev");

      if (!dev) throw new Error("Expected the created agent Dev");
      const started = await request(window, {
        type: "start-mission",
        projectId: created.projectId,
        agentAccountId: account.id,
        mode: "checkout",
        prompt: "Stock the pantry fixture:pantry",
        context: { mentions: [], attachmentIds: [] },
        model: null,
        effort: null,
        approvalMode: "auto",
        ownerBotId: dev.id,
      });

      if (started.type !== "mission-started") throw new Error("Expected a mission");

      await expect
        .poll(async () => {
          const snapshot = await request(window, { type: "snapshot" });

          return snapshot.type === "snapshot" ? snapshot.snapshot.activity.length : undefined;
        })
        .toBe(0);

      await window.evaluate(() => {
        location.hash = "/settings/behavior";
      });

      const setting = window.getByRole("switch", { name: "Watch pull requests", exact: true });

      await expect(setting).not.toBeChecked();
      expect(watchQueries, "nothing is watched before the setting is on").toBe(0);

      await setting.click();

      await expect(setting).toBeChecked();

      await desktop.screenshot(test.info().outputPath("settings-watch-pull-requests.png"));

      await window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, started.missionId);

      const transcript = window.getByRole("log", { name: "Messages", exact: true });
      const changed = { name: "Pull request changed", exact: true };
      const work = await openAgentWork(window);
      const wakeUp = work.getByRole("region", changed);

      await expect(wakeUp).toContainText("CI failed on #7: test. Dev is on it.", {
        timeout: 30_000,
      });

      await expect(
        window.getByRole("article", { name: "Dev message", exact: true }).last(),
      ).toContainText("Fixing the failing test.", { timeout: 30_000 });

      await expect(transcript.getByRole("region", changed)).toHaveCount(0);

      await wakeUp.getByRole("button").click();

      await expect(wakeUp.getByRole("link", { name: "Open octo/pantry#7" })).toHaveAttribute(
        "href",
        "https://github.com/octo/pantry/pull/7",
      );

      await expect(wakeUp).toContainText("https://github.com/octo/pantry/actions/runs/9");

      await desktop.screenshot(test.info().outputPath("mission-pull-request-wake-up.png"));

      const asked = watchQueries;

      await expect.poll(() => watchQueries, { timeout: 15_000 }).toBeGreaterThan(asked + 1);
      expect(
        fixture.server
          .conversationRequests()
          .filter((sent) => lastUserText(sent).includes("Chef watches pull request")).length,
        "the same failure wakes Dev once",
      ).toBe(1);

      await openMissionTool(window, "Changes");
      const details = missionSidebar(window);
      await details.getByRole("button", { name: /^Watch pull requests · / }).click();
      const watch = details.getByRole("combobox", { name: "Watch pull requests" });

      await expect(watch).toContainText("Default (On)");
      await expect(
        details.getByRole("list", { name: "Pull request watch status", exact: true }),
      ).toContainText("Watching #7: 1 of 5 wake-ups used.");

      await desktop.screenshot(test.info().outputPath("mission-watch-status.png"));

      await watch.click();
      await window.getByRole("option", { name: "Off", exact: true }).click();

      await expect(details).toContainText("Chef doesn't check this mission's pull requests.");

      await expect
        .poll(async () => {
          const snapshot = await request(window, { type: "snapshot" });

          return snapshot.type === "snapshot"
            ? [
                snapshot.snapshot.missions.find((mission) => mission.id === started.missionId)
                  ?.watchPullRequests,
                snapshot.snapshot.pullRequestWatches.length,
              ]
            : undefined;
        })
        .toEqual([false, 0]);
    });
  } finally {
    api.close();
    await rm(socketDirectory, { recursive: true, force: true });
  }
});
