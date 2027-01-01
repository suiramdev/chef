import { execFileSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";

import type { Command } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { missionTitle, openMissionTool } from "./mission-sidebar";
import { createTeam, withModelDesktop } from "./model-fixture";

const request = (window: Page, command: Command) =>
  window.evaluate((value) => globalThis.window.chef.request(value), command);

test("Ctrl+K finds and opens missions, agents, pages and actions with the keyboard alone", async () => {
  test.setTimeout(150_000);
  await withModelDesktop(async (desktop, fixture) => {
    const repository = path.join(desktop.directory, "pantry");

    await mkdir(repository);
    const git = (...args: string[]) => execFileSync("git", ["-C", repository, ...args]);

    git("init", "--initial-branch=main");
    git(
      "-c",
      "user.name=Chef test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--allow-empty",
      "-m",
      "Pantry",
    );

    const { window, account } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await createTeam(window);

    const palette = window.getByRole("dialog", { name: "Command palette", exact: true });
    const field = palette.getByRole("combobox", { name: "Search commands", exact: true });
    const group = (name: string) => palette.getByRole("group", { name, exact: true });
    const option = (name: string | RegExp) => palette.getByRole("option", { name });
    const selected = palette.getByRole("option", { selected: true });

    const search = async (query: string) => {
      await expect(palette).toHaveCount(0);

      await window.keyboard.press("ControlOrMeta+k");

      await expect(field).toBeFocused();

      await window.keyboard.type(query);
    };

    const createProject = async (name: string, folder?: string) => {
      const created = await request(window, {
        type: "create-project",
        name,
        sources: folder ? [{ type: "local", path: folder }] : [],
      });

      if (created.type !== "project-created") throw new Error("Expected a Project");

      return created.projectId;
    };

    const startMission = async (projectId: string, name: string) => {
      const started = await request(window, {
        type: "start-mission",
        projectId,
        agentAccountId: account.id,
        mode: "checkout",
        prompt: name,
        context: { mentions: [], attachmentIds: [] },
        model: null,
        effort: null,
        approvalMode: "ask",
      });

      if (started.type !== "mission-started")
        throw new Error(`Expected a Mission: ${JSON.stringify(started)}`);

      await expect
        .poll(
          async () => {
            const reply = await request(window, { type: "snapshot" });

            return reply.type === "snapshot" ? reply.snapshot.activity.length : undefined;
          },
          { timeout: 30_000 },
        )
        .toBe(0);

      await request(window, { type: "rename-mission", missionId: started.missionId, name });

      return started.missionId;
    };

    const pantry = await createProject("Pantry", repository);
    const cellar = await createProject("Cellar");
    const shelves = await startMission(pantry, "Sort the shelves");

    await startMission(cellar, "Label the bottles");
    const old = await startMission(cellar, "Forgotten crates");

    await request(window, { type: "set-mission-archived", missionId: old, archived: true });

    const opener = window
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("button", { name: "Search", exact: true });

    await expect(opener).toHaveText(/^SearchCtrlK$|^Search⌘K$/);

    await opener.click();

    await expect(field).toBeFocused();
    await expect(group("Missions").getByRole("option")).toHaveText([
      /^Label the bottles.*Cellar/,
      /^Sort the shelves.*Pantry/,
    ]);

    await window.keyboard.press("Escape");

    await expect(palette).toHaveCount(0);
    await expect(opener).toBeFocused();

    const prompt = window.getByRole("combobox", { name: "Prompt", exact: true });

    await prompt.click();
    await window.keyboard.type("Half a ");
    await search("pantry");

    await expect(group("Missions").getByRole("option")).toHaveText([/^Sort the shelves/]);
    await expect(option("New mission in Pantry")).toBeVisible();

    await desktop.screenshot(test.info().outputPath("palette-search.png"));
    await window.keyboard.press("ControlOrMeta+k");

    await expect(palette).toHaveCount(0);
    await expect(prompt).toBeFocused();

    await window.keyboard.type("sentence");

    await expect(prompt).toHaveText("Half a sentence");

    await search("zz");

    await expect(palette.getByText("No results for “zz”")).toBeVisible();
    await expect(palette.getByRole("option")).toHaveCount(0);

    await field.fill("zzz");

    await expect(group("Messages").getByText("No messages match")).toBeVisible();

    await field.fill("forgotten");

    await expect(palette.getByRole("option")).toHaveText([/^Forgotten crates.*Cellar.*Archived$/]);

    await field.fill("shelves");

    await expect(selected).toHaveText(/^Sort the shelves/);

    await window.keyboard.press("Enter");

    await expect(palette).toHaveCount(0);
    await expect(missionTitle(window)).toHaveText("Sort the shelves");
    expect(new URL(window.url()).hash).toBe(`#/missions/${shelves}`);

    const message = window.getByRole("combobox", { name: "Message", exact: true });

    await message.click();
    await window.keyboard.press("ControlOrMeta+k");

    await expect(palette.getByRole("group").first()).toHaveAccessibleName("This mission");
    await expect(selected).toHaveText("Rename");
    await expect(group("Pages")).toHaveCount(0);

    await expect(palette).toHaveCSS("opacity", "1");

    await desktop.screenshot(test.info().outputPath("palette-mission.png"));
    await window.keyboard.press("Enter");

    const rename = window.getByRole("dialog", { name: "Rename mission", exact: true });
    const name = rename.getByRole("textbox", { name: "Name", exact: true });

    await expect(name).toBeFocused();

    await window.keyboard.press("ControlOrMeta+k");

    await expect(palette).toHaveCount(0);

    await window.keyboard.type("Dust the shelves");
    await window.keyboard.press("Enter");

    await expect(rename).toHaveCount(0);
    await expect(missionTitle(window)).toHaveText("Dust the shelves");

    await openMissionTool(window, "Terminal");
    const terminal = window.getByRole("textbox", { name: "Terminal input", exact: true });

    await expect(terminal).toBeEnabled({ timeout: 20_000 });

    await terminal.focus();
    await window.keyboard.press("Control+k");
    await window.keyboard.press("Meta+k");

    await expect(terminal).toBeFocused();
    await expect(palette).toHaveCount(0);

    await message.click();
    await window.keyboard.press("ControlOrMeta+k");

    await expect(selected).toHaveText("Rename");

    await window.keyboard.press("ArrowDown");

    await expect(selected).toHaveText("Archive");

    await window.keyboard.press("Enter");

    const archive = window.getByRole("alertdialog", { name: "Archive “Dust the shelves”?" });

    await expect(archive).toBeVisible();

    await archive.getByRole("button", { name: "Archive", exact: true }).press("Enter");

    await expect(archive).toHaveCount(0);
    await expect(window.getByText("Mission archived", { exact: true })).toBeVisible();
    await expect.poll(() => new URL(window.url()).hash).toBe("#/");

    await search("dev");
    await window.keyboard.press("Enter");

    await expect.poll(() => new URL(window.url()).hash).toMatch(/^#\/agents\//);

    await search("pull requests");
    await window.keyboard.press("Enter");

    await expect.poll(() => new URL(window.url()).hash).toBe("#/contributions");

    await search("appearance");
    await window.keyboard.press("Enter");

    await expect.poll(() => new URL(window.url()).hash).toBe("#/settings/appearance");

    await search("new mission cellar");
    await window.keyboard.press("Enter");

    await expect(window.getByRole("combobox", { name: "Project", exact: true })).toHaveText(
      "Cellar",
    );
  });
});
