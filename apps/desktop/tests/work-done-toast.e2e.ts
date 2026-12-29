import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Effect, Schema } from "effect";
import type { Locator, Page } from "playwright";

import { runEffect } from "./effect-runner";
import { withPiDesktop } from "./pi-fixture";
import { steps } from "./pi-model-server";

const GraphQLRequest = Schema.fromJsonString(
  Schema.Struct({
    query: Schema.String,
    variables: Schema.Record(Schema.String, Schema.String),
  }),
);

const git = (directory: string, ...args: string[]) =>
  execFileSync("git", ["-C", directory, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  }).trim();

const request = (window: Page, command: Command): Promise<Reply> =>
  window.evaluate((value) => globalThis.window.chef.request(value), command);

const longReport = Array.from(
  { length: 60 },
  (_, index) => `- Finished step ${index + 1} of the engine.`,
).join("\n");

const say = (text: string, workDone?: boolean) => ({
  toolCall: {
    name: "send_message",
    arguments: { text, final: true, ...(workDone === undefined ? undefined : { workDone }) },
  },
});

function pullRequest(
  state: "OPEN" | "MERGED",
  { draft = false, conflicting = false }: { draft?: boolean; conflicting?: boolean } = {},
) {
  return {
    id: "PR_21",
    number: 21,
    title: "Ship engine",
    body: "",
    url: "https://github.com/ada/engine/pull/21",
    state,
    isDraft: draft,
    baseRepository: {
      nameWithOwner: "ada/engine",
      mergeCommitAllowed: true,
      squashMergeAllowed: true,
      rebaseMergeAllowed: true,
    },
    baseRefName: "main",
    headRefName: "feature",
    headRefOid: "c0ffee",
    mergeable: conflicting ? "CONFLICTING" : "MERGEABLE",
    mergeStateStatus: draft ? "DRAFT" : conflicting ? "DIRTY" : "CLEAN",
    reviewDecision: null,
    additions: 1,
    deletions: 0,
    changedFiles: 1,
    commits: {
      nodes: [
        {
          commit: {
            statusCheckRollup: {
              contexts: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
            },
          },
        },
      ],
    },
  };
}

test("once the agent calls its work finished, a toast above the composer asks the agent for the pull request or opens the creation form, marks it ready, has its conflicts fixed, then squashes and merges it and suggests archiving or deleting the mission", async () => {
  test.setTimeout(120_000);
  const socketDirectory = await mkdtemp(path.join(tmpdir(), "chef-gh-"));
  const socket = path.join(socketDirectory, "api.sock");
  const merges: Array<Readonly<Record<string, string>>> = [];
  let current: ReturnType<typeof pullRequest> | undefined;
  let readyRefused = true;

  const respond = ({ query, variables }: typeof GraphQLRequest.Type) => {
    if (query.includes("createPullRequest")) {
      current = pullRequest("OPEN", { draft: true });

      return { createPullRequest: { pullRequest: current } };
    }

    if (query.includes("markPullRequestReadyForReview")) {
      if (readyRefused) return undefined;
      current = pullRequest("OPEN", { conflicting: true });

      return { markPullRequestReadyForReview: { pullRequest: { id: current.id } } };
    }

    if (query.includes("pullRequest(number: 21)")) return { repository: { pullRequest: current } };

    if (query.includes("mergePullRequest")) {
      merges.push(variables);
      current = pullRequest("MERGED");

      return { mergePullRequest: { pullRequest: current } };
    }

    return {
      repository: {
        id: "R_ada",
        nameWithOwner: "ada/engine",
        defaultBranchRef: { name: "main" },
        parent: null,
        ref: current
          ? {
              open: { nodes: current.state === "OPEN" ? [current] : [] },
              latest: { nodes: [current] },
            }
          : null,
        pullRequests: { nodes: current ? [current] : [] },
      },
    };
  };

  const api = createServer(async (incoming, response) => {
    const chunks: Buffer[] = [];

    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    const body = Schema.decodeUnknownSync(GraphQLRequest)(Buffer.concat(chunks).toString());

    response.setHeader("content-type", "application/json");
    const data = respond(body);

    response.end(
      JSON.stringify(data ? { data } : { data: null, errors: [{ message: "Drafts are locked." }] }),
    );
  });

  api.listen(socket);
  await once(api, "listening");

  await runEffect(
    Effect.tryPromise({
      try: () =>
        withPiDesktop(async (desktop, pi) => {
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
          await writeFile(
            path.join(ghConfig, "hosts.yml"),
            "github.com:\n  users:\n    ada:\n      oauth_token: gho_fixture\n  oauth_token: gho_fixture\n  user: ada\n",
          );

          pi.server.script(
            "fixture:start",
            steps(
              {
                toolCall: { name: "write", arguments: { path: "CHANGE.txt", content: "Change\n" } },
              },
              say("Half of it is in place. Which name do you want?"),
            ),
          );

          pi.server.script("Resolve the merge conflicts of pull request #21", (_request, step) => {
            current = pullRequest("OPEN");

            return step === 0 ? say("The conflicts are resolved.", true) : undefined;
          });

          pi.server.script("Open a pull request for the work in", (_request, step) =>
            step === 0 ? say("I need your sign-in to push.", true) : undefined,
          );

          pi.server.script(
            "fixture:finish",
            steps(say(`${longReport}\n\nThe engine is ready.`, true)),
          );

          pi.server.script("fixture:again", steps(say("Checked once more.", true)));

          const { window, account } = await pi.launch();

          await window.emulateMedia({ reducedMotion: "reduce" });
          const project = await request(window, {
            type: "create-project",
            name: "Product",
            sources: [{ type: "local", path: engine }],
          });

          if (project.type !== "project-created") throw new Error("Expected Project creation");
          const repositoryId = project.snapshot.projects.find(
            (item) => item.id === project.projectId,
          )?.repositories[0]?.id;

          if (!repositoryId) throw new Error("Expected the registered Repository");
          const started = await request(window, {
            type: "start-mission",
            projectId: project.projectId,
            agentAccountId: account.id,
            mode: "worktree",
            prompt: "fixture:start in @engine",
            context: {
              mentions: [{ start: 17, end: 24, target: { type: "repository", repositoryId } }],
              attachmentIds: [],
            },
            model: null,
            effort: null,
            approvalMode: "auto",
          });

          if (started.type !== "mission-started") throw new Error("Expected a Mission");
          await window.evaluate((id) => {
            location.hash = `/missions/${id}`;
          }, started.missionId);

          const conversation = window.getByRole("region", {
            name: "Mission conversation",
            exact: true,
          });

          const composer = window.getByRole("form", { name: "Send message", exact: true });
          const open = conversation.getByRole("button", {
            name: "Open a pull request",
            exact: true,
          });

          const squash = conversation.getByRole("button", { name: "Squash & merge", exact: true });

          await expect(conversation.getByText("Which name do you want?")).toBeVisible({
            timeout: 30_000,
          });

          await expect(composer.getByRole("button", { name: "Stop agent" })).toHaveCount(0);
          await expect
            .poll(async () => {
              const reply = await request(window, {
                type: "mission-pull-requests",
                missionId: started.missionId,
              });

              return reply.type === "mission-pull-requests" && reply.pullRequests[0]?.changed;
            })
            .toBe(true);

          await expect(open).toHaveCount(0);

          const message = window.getByLabel("Message", { exact: true });

          await message.fill("fixture:finish");
          await message.press("Enter");

          await expect(conversation.getByText("Work finished", { exact: true })).toBeVisible({
            timeout: 30_000,
          });

          await expect(open).toBeVisible();
          await expect(squash).toHaveCount(0);

          const transcript = window.getByRole("region", {
            name: "Conversation transcript",
            exact: true,
          });

          const toast = conversation.locator('[data-slot="composer-toast"] > div');
          const jump = conversation.getByRole("button", { name: "Jump to latest", exact: true });
          const box = async (target: Locator) => {
            const bounds = await target.boundingBox();

            if (!bounds) throw new Error("Expected a visible element");

            return { top: bounds.y, bottom: bounds.y + bounds.height };
          };

          const clearance = async (above: Locator, below: Locator) =>
            (await box(below)).top - (await box(above)).bottom;

          await expect(jump).toHaveCount(0);
          await expect
            .poll(() => clearance(conversation.getByText("The engine is ready."), toast))
            .toBeGreaterThan(0);

          await expect.poll(() => clearance(transcript, toast)).toBeCloseTo(8, 0);
          await expect.poll(() => clearance(toast, composer)).toBeCloseTo(8, 0);

          await transcript.hover();
          await window.mouse.wheel(0, -300);

          await expect(jump).toBeVisible();
          await expect.poll(() => clearance(jump, toast)).toBeGreaterThan(8);
          await expect.poll(() => clearance(transcript, toast)).toBeCloseTo(8, 0);

          await desktop.screenshot(test.info().outputPath("work-done-open.png"));

          await window.reload();
          await open.click();

          await expect(
            window
              .getByRole("log", { name: "Messages", exact: true })
              .getByText("then open a pull request into ada/engine:main."),
          ).toBeVisible();

          await expect(conversation.getByText("I need your sign-in to push.")).toBeVisible({
            timeout: 30_000,
          });

          await expect(open).toBeEnabled({ timeout: 30_000 });

          await conversation
            .getByRole("button", { name: "Create the pull request manually", exact: true })
            .click();

          const dialog = window.getByRole("dialog", { name: "Open a pull request", exact: true });

          await dialog.getByLabel("Title", { exact: true }).fill("Ship engine");
          await desktop.screenshot(test.info().outputPath("work-done-dialog.png"));
          await dialog.getByRole("button", { name: "Create pull request", exact: true }).click();

          await expect(dialog).toHaveCount(0);

          const state = (text: string) =>
            conversation.getByText(`Work finished. Pull request #21 ${text}.`, { exact: true });

          const ready = conversation.getByRole("button", { name: "Mark as ready", exact: true });
          const fix = conversation.getByRole("button", { name: "Fix conflicts", exact: true });

          await expect(state("is a draft")).toBeVisible();
          await expect(squash).toHaveCount(0);

          await ready.click();

          await expect(conversation.getByRole("alert")).toContainText("Drafts are locked.");
          await expect(ready).toBeEnabled();

          readyRefused = false;
          await desktop.screenshot(test.info().outputPath("work-done-draft.png"));
          await ready.click();

          await expect(state("conflicts with main")).toBeVisible();
          await expect(ready).toHaveCount(0);
          await expect(squash).toHaveCount(0);

          await desktop.screenshot(test.info().outputPath("work-done-conflicts.png"));
          await fix.click();

          await expect(conversation.getByText("The conflicts are resolved.")).toBeVisible({
            timeout: 30_000,
          });

          await expect(state("is open")).toBeVisible({ timeout: 30_000 });
          await expect(fix).toHaveCount(0);
          await expect(open).toHaveCount(0);

          await desktop.screenshot(test.info().outputPath("work-done-squash.png"));
          await conversation.getByRole("button", { name: "Close toast", exact: true }).click();

          await expect(squash).toHaveCount(0);
          await expect(message).toBeFocused();

          await window.reload();

          await expect(conversation.getByText("The conflicts are resolved.")).toBeVisible();
          await expect
            .poll(async () => {
              const reply = await request(window, {
                type: "mission-pull-requests",
                missionId: started.missionId,
              });

              return reply.type === "mission-pull-requests" && reply.pullRequests[0]?.result.status;
            })
            .toBe("found");

          await expect(state("is open")).toHaveCount(0);

          await message.fill("fixture:again");
          await message.press("Enter");

          await expect(state("is open")).toBeVisible({ timeout: 30_000 });

          await squash.click();

          const confirm = window.getByRole("alertdialog", {
            name: "Merge #21 into main?",
            exact: true,
          });

          await expect(confirm.getByRole("radio", { name: "Squash and merge" })).toBeChecked();

          await confirm.getByRole("button", { name: "Squash and merge", exact: true }).click();

          await expect(confirm).toHaveCount(0);
          await expect(squash).toHaveCount(0);
          await expect(conversation.getByText(/^Work finished/)).toHaveCount(0);

          expect(merges).toEqual([{ id: "PR_21", method: "SQUASH", expected: "c0ffee" }]);

          const merged = conversation.getByText(
            "Pull request #21 is merged. Archive this mission?",
            { exact: true },
          );

          const archive = conversation.getByRole("button", { name: "Archive", exact: true });
          const missionState = async () => {
            const reply = await request(window, { type: "snapshot" });

            if (reply.type !== "snapshot") throw new Error("Expected a snapshot");
            const mission = reply.snapshot.missions.find((item) => item.id === started.missionId);

            return mission ? (mission.archivedAt === null ? "active" : "archived") : "deleted";
          };

          await expect(merged).toBeVisible();

          await desktop.screenshot(test.info().outputPath("merged.png"));

          await conversation.getByRole("button", { name: "Delete…", exact: true }).click();
          const deletion = window.getByRole("alertdialog", { name: /^Delete “.*” permanently\?$/ });

          await expect(deletion).toBeVisible();

          await deletion.getByRole("button", { name: "Cancel", exact: true }).click();

          await expect(deletion).toHaveCount(0);
          expect(await missionState()).toBe("active");

          await archive.click();

          await expect.poll(missionState).toBe("archived");
          await expect(conversation).toHaveCount(0);

          await window.getByRole("button", { name: "Undo", exact: true }).click();

          await expect.poll(missionState).toBe("active");

          await window.evaluate((id) => {
            location.hash = `/missions/${id}`;
          }, started.missionId);

          await expect(merged).toBeVisible();

          await conversation.getByRole("button", { name: "Close toast", exact: true }).click();

          await expect(merged).toHaveCount(0);
          await expect(message).toBeFocused();

          await message.fill("fixture:again");
          await message.press("Enter");

          await expect(conversation.getByText("Checked once more.")).toHaveCount(2, {
            timeout: 30_000,
          });

          await window.reload();

          await expect(conversation.getByText("Checked once more.")).toHaveCount(2);
          await expect(composer.getByRole("button", { name: "Stop agent" })).toHaveCount(0);
          await expect(merged).toHaveCount(0);
        }),
      catch: (error) => error,
    }).pipe(
      Effect.ensuring(
        Effect.promise(async () => {
          api.closeAllConnections();
          await new Promise<void>((resolve) => {
            api.close(() => resolve());
          });

          await rm(socketDirectory, { recursive: true, force: true });
        }),
      ),
    ),
  );
});
