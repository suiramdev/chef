import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import {
  closeMissionSidebar,
  missionSidebar,
  missionTitle,
  openMissionTool,
} from "./mission-sidebar";
import { chooseModel, withModelDesktop } from "./model-fixture";
import { lastUserText } from "./model-server";

const request = async (window: Page, command: Parameters<Window["chef"]["request"]>[0]) =>
  window.evaluate((sent) => globalThis.window.chef.request(sent), command);

const settled = (window: Page) =>
  window.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          !(animation.timeline instanceof DocumentTimeline) || animation.playState !== "running",
      ),
  );

test("a mission shows its name and number, opens its details from the name, and keeps its changes and terminal in one sidebar that starts closed", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      (sent) => sent.kind === "conversation" && lastUserText(sent).includes("fixture:sidebar"),
      () => ({ text: "Shelves sorted." }),
    );

    const repository = path.join(desktop.directory, "pantry");
    const git = (...args: string[]) => execFileSync("git", ["-C", repository, ...args]);

    execFileSync("git", ["init", "--initial-branch=main", repository]);
    await writeFile(path.join(repository, "shelves.txt"), "jam\n");
    git("add", ".");
    git(
      "-c",
      "user.name=Chef",
      "-c",
      "user.email=chef@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      "Shelves",
    );

    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });

    const created = await request(window, {
      type: "create-project",
      name: "Pantry",
      sources: [{ type: "local", path: repository }],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await chooseModel(window);
    await window.getByRole("combobox", { name: "Prompt", exact: true }).click();
    await window.keyboard.type("sort the shelves fixture:sidebar");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByRole("article", { name: "Agent message", exact: true })).toContainText(
      "Shelves sorted.",
      { timeout: 30_000 },
    );

    const missionId = new URL(window.url()).hash.split("/").at(-1)?.split("?")[0];

    if (!missionId) throw new Error("Expected the mission route");
    await request(window, { type: "rename-mission", missionId, name: "Sort the shelves" });

    await expect(missionTitle(window)).toHaveText("Sort the shelves");
    await expect(window.getByText("M-1", { exact: true })).toBeVisible();
    await expect(missionSidebar(window)).toHaveCount(0);

    await settled(window);
    await desktop.screenshot(test.info().outputPath("mission-default.png"));

    await missionTitle(window).click();
    const details = window.getByRole("region", { name: "Mission details", exact: true });
    const reply = await request(window, { type: "snapshot" });

    if (reply.type !== "snapshot") throw new Error("Expected snapshot");
    const workspace = reply.snapshot.missions.find((item) => item.id === missionId)?.workspaces[0];

    if (!workspace?.branch) throw new Error("Expected a workspace with a branch");
    await writeFile(path.join(workspace.workspacePath, "shelves.txt"), "jam\nhoney\n");

    await expect(details.getByText("pantry", { exact: true })).toBeVisible();
    await expect(details.getByText(workspace.branch, { exact: true })).toBeVisible();
    await expect(details.getByText("Just now", { exact: true })).toBeVisible();

    await settled(window);
    await desktop.screenshot(test.info().outputPath("mission-details.png"));

    await details.getByRole("button", { name: "More actions", exact: true }).click();
    await window.getByRole("menuitem", { name: "Rename", exact: true }).click();
    const dialog = window.getByRole("dialog").filter({ has: window.getByRole("textbox") });

    await expect(details).toHaveCount(0);
    await expect(dialog.getByRole("textbox")).toBeFocused();

    await dialog.getByRole("textbox").fill("Sort every shelf");
    await window.keyboard.press("Enter");

    await expect(missionTitle(window)).toHaveText("Sort every shelf");

    await openMissionTool(window, "Activity");

    await expect(missionSidebar(window)).toContainText("Nothing handed off yet");

    await settled(window);
    await desktop.screenshot(test.info().outputPath("mission-sidebar-activity.png"));

    await openMissionTool(window, "Changes");

    await expect(missionSidebar(window).getByText("shelves.txt").first()).toBeVisible();

    await openMissionTool(window, "Terminal");

    await expect(window.getByRole("textbox", { name: "Terminal input", exact: true })).toBeEnabled({
      timeout: 20_000,
    });

    await expect(missionSidebar(window).getByText("shelves.txt").first()).toBeVisible();

    await settled(window);
    await desktop.screenshot(test.info().outputPath("mission-sidebar-changes-terminal.png"));

    await window.emulateMedia({ colorScheme: "dark" });
    await settled(window);
    await desktop.screenshot(test.info().outputPath("mission-sidebar-dark.png"));
    await window.emulateMedia({ colorScheme: "light" });

    const conversation = window.getByRole("region", { name: "Mission conversation", exact: true });

    await desktop.resize(900, 700);
    await settled(window);

    const [narrow, sidebar] = await Promise.all([
      conversation.boundingBox(),
      missionSidebar(window).boundingBox(),
    ]);

    if (!narrow || !sidebar) throw new Error("Expected the mission laid out");

    expect(sidebar.x, "the sidebar covers a narrow conversation").toBeLessThan(
      narrow.x + narrow.width,
    );

    await desktop.screenshot(test.info().outputPath("mission-sidebar-narrow.png"));
    await closeMissionSidebar(window);

    await expect(missionSidebar(window)).toHaveCount(0);
  });
});
