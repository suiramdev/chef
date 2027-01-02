import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { missionTitle } from "./mission-sidebar";
import { chooseModel, createTeam, withModelDesktop } from "./model-fixture";
import { firstUserText, submit } from "./model-server";
import { openAgentWork, unfoldThinking } from "./thinking";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected snapshot");

  return reply.snapshot;
}

test("a mission an agent starts with create_mission and hands to another agent nests under its parent in the sidebar, links back to it, and the parent's thread links to it with its owner's avatar", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (_desktop, fixture) => {
    const parentPrompt = "fixture:split-work";
    const childPrompt = "fixture:child-task";

    fixture.server.generate("title", (sent) =>
      firstUserText(sent).includes(childPrompt)
        ? submit({ title: "Child task", type: "fix", branch: "child-task" })
        : submit({ title: "Split work", type: "feat", branch: "split-work" }),
    );

    fixture.server.script(parentPrompt, (_sent, step) =>
      step === 0
        ? {
            toolCall: {
              name: "create_mission",
              arguments: { prompt: childPrompt, subMission: true, owner: "Reviewer" },
            },
          }
        : { text: "Started the child mission." },
    );

    fixture.server.script(childPrompt, () => ({ text: "Child task done." }));

    const { window } = await fixture.launch();

    await createTeam(window);

    await window.emulateMedia({ reducedMotion: "reduce" });
    const created = await request(window, {
      type: "create-project",
      name: "Started missions",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await chooseModel(window, form);
    await form.getByLabel("Prompt", { exact: true }).fill(parentPrompt);
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);
    await expect(
      window.getByRole("article", { name: "Agent message", exact: true }).last(),
    ).toContainText("Started the child mission.", { timeout: 20_000 });

    await expect
      .poll(async () => (await snapshot(window)).missions.map((mission) => mission.name).sort())
      .toEqual(["Child task", "Split work"]);

    const { missions, bots } = await snapshot(window);
    const parent = missions.find((mission) => mission.name === "Split work")!;
    const child = missions.find((mission) => mission.name === "Child task")!;
    const reviewer = bots.find((bot) => bot.name === "Reviewer")!;

    expect(parent.parentMissionId).toBeNull();
    expect(child.parentMissionId).toBe(parent.id);
    expect(child.startedFrom).toEqual({ type: "mission", missionId: parent.id });
    expect(parent.ownerBotId).toBeNull();
    expect(child.ownerBotId).toBe(reviewer.id);
    expect(child.mode).toBe("worktree");
    expect(child.projectId).toBe(created.projectId);

    const sidebar = window.getByRole("navigation", { name: "Main", exact: true });
    const nested = sidebar.getByRole("list", {
      name: "Missions started by Split work",
      exact: true,
    });

    await expect(nested.getByRole("link", { name: /^Child task/ })).toBeVisible();
    await expect(nested.getByRole("link", { name: /^Split work/ })).toHaveCount(0);

    const toggle = sidebar.getByRole("button", {
      name: "Sub-missions of Split work",
      exact: true,
    });

    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    await window.screenshot({ path: test.info().outputPath("sub-missions-expanded.png") });
    await toggle.click();

    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(nested).toHaveCount(0);

    await window.screenshot({ path: test.info().outputPath("sub-missions-collapsed.png") });
    await toggle.click();

    await expect(nested.getByRole("link", { name: /^Child task/ })).toBeVisible();

    await toggle.click();

    await expect(nested).toHaveCount(0);

    const work = await openAgentWork(window);
    const trace = work.locator('[data-slot="run-trace"]');

    await unfoldThinking(trace);

    const started = trace.getByRole("button", { name: /^Started a mission\s*Child task/ });

    await started.click();

    const entry = work.getByRole("link", { name: "Child task", exact: true });
    const row = work.locator('[data-slot="started-mission"]');

    await expect(entry).toBeVisible();
    await expect(
      row.getByRole("img", { name: "Reviewer owns this mission", exact: true }),
    ).toBeVisible();

    await window.waitForFunction(() =>
      document
        .getAnimations()
        .every(
          (animation) =>
            !(animation.timeline instanceof DocumentTimeline) || animation.playState !== "running",
        ),
    );

    await window.screenshot({ path: test.info().outputPath("started-mission-row.png") });

    await entry.click();

    await expect(window).toHaveURL(new RegExp(`#/missions/${child.id}`));
    await expect(window.getByRole("heading", { name: "Child task", exact: true })).toBeVisible();
    await expect(nested.getByRole("link", { name: /^Child task/ })).toBeVisible();
    await expect(
      window.getByRole("article", { name: "Reviewer message", exact: true }).last(),
    ).toContainText("Child task done.", { timeout: 20_000 });

    await missionTitle(window).click();
    await window
      .getByRole("region", { name: "Mission details", exact: true })
      .getByRole("link", { name: "Split work", exact: true })
      .click();

    await expect(window).toHaveURL(new RegExp(`#/missions/${parent.id}`));
    await expect(window.getByRole("heading", { name: "Split work", exact: true })).toBeVisible();
  });
});
