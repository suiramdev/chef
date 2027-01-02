import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { openMissionTool } from "./mission-sidebar";
import { withModelDesktop } from "./model-fixture";
import { lastToolResult } from "./model-server";

test.skip(process.platform !== "win32", "Covers named pipes, Git Bash and cmd.exe");

test("on Windows, an agent works in a worktree, its terminal opens there, and both survive the daemon being ended", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop, fixture) => {
    const repository = path.join(desktop.directory, "kitchen");
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", repository, ...args], { encoding: "utf8" });

    execFileSync("git", ["init", "--initial-branch=main", repository]);
    await writeFile(path.join(repository, "recipe.txt"), "salt\n");
    git("add", "recipe.txt");
    git("-c", "user.name=Chef", "-c", "user.email=chef@example.invalid", "commit", "-m", "Fixture");

    fixture.server.script("fixture:windows", (request, step) =>
      step === 0
        ? { toolCall: { name: "bash", arguments: { command: "cat recipe.txt > served.txt; pwd" } } }
        : { text: `Served from ${lastToolResult(request)}` },
    );

    let { window, account } = await fixture.launch();

    const project = await window.evaluate(
      (source) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Kitchen",
          sources: [{ type: "local", path: source }],
        }),
      repository,
    );

    if (project.type !== "project-created")
      throw new Error(`Expected a Project: ${JSON.stringify(project)}`);

    const attached = project.snapshot.projects.find((item) => item.id === project.projectId)
      ?.repositories[0];

    if (!attached) throw new Error("Expected a repository");

    const started = await window.evaluate((command) => globalThis.window.chef.request(command), {
      type: "start-mission",
      projectId: project.projectId,
      agentAccountId: account.id,
      mode: "worktree",
      prompt: "@kitchen fixture:windows",
      model: null,
      effort: null,
      approvalMode: "auto",
      context: {
        mentions: [{ start: 0, end: 8, target: { type: "repository", repositoryId: attached.id } }],
        attachmentIds: [],
      },
    } as const);

    if (started.type !== "mission-started")
      throw new Error(`Expected a Mission: ${JSON.stringify(started)}`);

    const open = () =>
      window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, started.missionId);

    const answer = () => window.getByRole("article", { name: "Agent message", exact: true }).last();

    await open();

    await expect(answer()).toContainText("Served from", { timeout: 60_000 });
    await expect(answer()).toContainText("worktrees");

    expect(git("worktree", "list").trim().split("\n")).toHaveLength(2);

    await openMissionTool(window, "Terminal");
    const terminal = window.getByRole("textbox", { name: "Terminal input", exact: true });
    const screen = window.locator(".xterm-accessibility-tree");

    await expect(terminal).toBeEnabled();

    await terminal.focus();
    await terminal.pressSequentially("type served.txt && echo CHEF_%OS%");
    await window.keyboard.press("Enter");

    await expect(screen).toContainText("CHEF_Windows_NT");
    await expect(screen).toContainText("salt");

    await desktop.close();
    await desktop.stopDaemon();
    ({ window, account } = await fixture.launch());
    await open();

    await expect(answer()).toContainText("Served from");
  });
});
