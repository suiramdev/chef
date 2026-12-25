import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command } from "@chef/protocol";
import { expect, test } from "@playwright/test";

import { missionTitle } from "./mission-sidebar";
import { createTeam, withPiDesktop } from "./pi-fixture";

function git(repository: string, ...args: string[]) {
  execFileSync(
    "git",
    [
      "-C",
      repository,
      "-c",
      "user.name=Chef test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } },
  );
}

test("a mission's receipt shows its usage and its branch's changes, hides names, and is copied and saved as a PNG", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "cookbook");

    await mkdir(repository);
    git(repository, "init", "--initial-branch=main");
    await writeFile(path.join(repository, "menu.txt"), "soup\nbread\n");
    git(repository, "add", ".");
    git(repository, "commit", "-m", "Menu");

    const { window, account } = await pi.launch();
    const request = (command: Command) =>
      window.evaluate((value) => globalThis.window.chef.request(value), command);

    await createTeam(window);
    const listed = await request({ type: "list-bots" });
    const project = await request({
      type: "create-project",
      name: "Cookbook",
      sources: [{ type: "local", path: repository }],
    });

    if (listed.type !== "bots" || project.type !== "project-created")
      throw new Error("Expected the agents and a Project");

    const started = await request({
      type: "start-mission",
      projectId: project.projectId,
      agentAccountId: account.id,
      ownerBotId: listed.bots.find((bot) => bot.name === "Dev")?.id,
      mode: "worktree",
      prompt: "Shorten the menu",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "ask",
    });

    if (started.type !== "mission-started") throw new Error("Expected a Mission");
    const { missionId } = started;
    let workspacePath = "";

    await expect
      .poll(async () => {
        const reply = await request({ type: "snapshot" });

        if (reply.type !== "snapshot") return undefined;
        workspacePath =
          reply.snapshot.missions.find((item) => item.id === missionId)?.workspaces[0]
            ?.workspacePath ?? "";

        return { ready: workspacePath !== "", active: reply.snapshot.activity.length };
      })
      .toEqual({ ready: true, active: 0 });

    await request({ type: "rename-mission", missionId, name: "Secret menu" });
    await writeFile(path.join(workspacePath, "menu.txt"), "soup\n");
    git(workspacePath, "commit", "-am", "Shorter");
    await writeFile(path.join(workspacePath, "dessert.txt"), "cake\npie\n");

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    await expect(missionTitle(window)).toHaveText("Secret menu");

    await missionTitle(window).click();
    await window
      .getByRole("region", { name: "Mission details", exact: true })
      .getByRole("button", { name: "More actions", exact: true })
      .click();

    await window.getByRole("menuitem", { name: "View receipt", exact: true }).click();

    const receipt = window
      .getByRole("dialog", { name: "Mission receipt", exact: true })
      .getByRole("region", { name: "Receipt", exact: true });

    await expect(receipt).toContainText("Secret menu");
    await expect(receipt).toContainText("Served by Dev");
    await expect(receipt).toContainText(pi.modelName);
    await expect(receipt).toContainText(
      /Files changed\s*2\s*Lines added\s*\+2\s*Lines removed\s*−1/,
    );

    await expect(receipt).toContainText(/Total\s*\$0\.00/);
    await expect(receipt).not.toContainText("Pull request");
    await expect(receipt).not.toContainText("menu.txt");

    await window.getByRole("switch", { name: "Hide names", exact: true }).click();

    await expect(receipt).not.toContainText("Secret menu");
    await expect(receipt).not.toContainText("Dev");
    await expect(receipt).toContainText("Files changed");

    const copy = window.getByRole("button", { name: "Copy image", exact: true });

    await expect(copy).toBeEnabled();

    await desktop.screenshot(test.info().outputPath("mission-receipt.png"));
    await copy.click();

    await expect(window.getByText("Receipt copied.", { exact: true })).toBeVisible();

    const saved = path.join(desktop.directory, "receipt.png");

    await desktop.application().evaluate(({ BrowserWindow }, destination) => {
      BrowserWindow.getAllWindows()[0]?.webContents.session.once("will-download", (_event, item) =>
        item.setSavePath(destination),
      );
    }, saved);

    await window.getByRole("button", { name: "Save image", exact: true }).click();

    await expect
      .poll(async () => {
        const image = await readFile(saved).catch(() => Buffer.alloc(0));

        return (
          image.length > 24 && {
            type: image.toString("latin1", 1, 4),
            width: image.readUInt32BE(16),
          }
        );
      })
      .toEqual({ type: "PNG", width: 704 });
  });
});
