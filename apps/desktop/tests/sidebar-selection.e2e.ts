import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { createTeam, withModelDesktop } from "./model-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected a snapshot");

  return reply.snapshot;
}

test("Shift+click selects sidebar rows of every type, and the context menu acts on all of them while a single row keeps its own menu", async () => {
  test.setTimeout(150_000);
  await withModelDesktop(async (desktop, fixture) => {
    const { window, account } = await fixture.launch();

    await createTeam(window);

    const capture = async (file: string) => {
      await window.waitForFunction(() =>
        document
          .getAnimations()
          .every(
            (animation) =>
              !(animation.timeline instanceof DocumentTimeline) ||
              animation.playState !== "running",
          ),
      );

      await desktop.screenshot(file);
    };

    await window.emulateMedia({ reducedMotion: "reduce" });

    const createProject = async (name: string) => {
      const reply = await request(window, { type: "create-project", name, sources: [] });

      if (reply.type !== "project-created") throw new Error("Expected a Project");

      return reply.projectId;
    };

    const projectId = await createProject("Kitchen");

    await createProject("Cellar");

    const names = ["Bread", "Cheese", "Dessert", "Espresso"];

    for (const name of names) {
      const reply = await request(window, {
        type: "start-mission",
        projectId,
        prompt: name,
        agentAccountId: account.id,
        model: fixture.model,
        effort: null,
        mode: "checkout",
        approvalMode: "auto",
        context: { mentions: [], attachmentIds: [] },
      });

      if (reply.type !== "mission-started") throw new Error(`Expected a Mission: ${reply.type}`);

      await request(window, { type: "rename-mission", missionId: reply.missionId, name });
    }

    await expect.poll(async () => (await snapshot(window)).activity.length).toBe(0);

    const main = window.getByRole("navigation", { name: "Main", exact: true });
    const archive = window.getByRole("navigation", { name: "Archived missions", exact: true });
    const mission = (name: string) => main.getByRole("link", { name: new RegExp(`^${name}(,|$)`) });
    const archived = (name: string) => archive.getByRole("link", { name, exact: true });
    const agent = (name: string) => main.getByRole("link", { name: new RegExp(`^${name},`) });
    const project = (name: string) => main.getByRole("button", { name, exact: true });
    const item = (name: string) => window.getByRole("menuitem", { name, exact: true });
    const selected = window.locator("[data-selection-key][data-selected]");
    const shift = { modifiers: ["Shift" as const] };
    const archivedNames = async () =>
      (await snapshot(window)).missions
        .flatMap((entry) => (entry.archivedAt === null ? [] : [entry.name]))
        .toSorted();

    await project("Kitchen").click();

    const order = await main.locator('[data-selection-key^="mission:"]').allTextContents();

    expect(order.toSorted()).toEqual(names);

    const [first = "", second = "", third = "", fourth = ""] = order;

    await mission(first).click();
    const opened = window.url();

    await mission(third).click(shift);

    await expect(selected).toHaveText([first, second, third]);
    await expect(mission(second)).toHaveAccessibleDescription(/Selected$/);
    expect(window.url()).toBe(opened);

    await mission(second).click(shift);

    await expect(selected).toHaveText([first, third]);

    await mission(third).click({ button: "right" });

    await expect(window.getByText("2 selected", { exact: true })).toBeVisible();
    await expect(item("Rename")).toHaveCount(0);

    await capture(test.info().outputPath("missions-menu.png"));
    await item("Hand off 2 missions").click();
    await window.getByRole("menuitemradio", { name: /^Reviewer/ }).click();

    await expect
      .poll(
        async () => (await snapshot(window)).missions.filter((entry) => entry.ownerBotId).length,
      )
      .toBe(2);

    await expect(selected).toHaveCount(2);

    await mission(fourth).click({ button: "right" });

    await expect(item("Rename")).toBeVisible();
    await expect(selected).toHaveCount(0);

    await window.keyboard.press("Escape");
    await mission(second).click(shift);
    await mission(second).click({ button: "right" });

    await expect(item("Rename")).toBeVisible();
    await expect(item("Archive")).toBeVisible();

    await window.keyboard.press("Escape");

    await expect(window.getByRole("menu")).toHaveCount(0);
    await expect(selected).toHaveCount(1);

    await window.keyboard.press("Escape");

    await expect(selected).toHaveCount(0);

    await mission(second).click(shift);
    await mission(fourth).click(shift);

    await expect(selected).toHaveCount(3);

    await mission(fourth).click({ button: "right" });
    await item("Archive 3 missions").click();

    const archiving = window.getByRole("alertdialog", { name: "Archive 3 missions?" });

    await expect(
      archiving.getByRole("list", { name: "Items to archive" }).getByRole("listitem"),
    ).toHaveText([second, third, fourth]);

    await archiving.getByRole("button", { name: "Archive", exact: true }).click();

    await expect.poll(archivedNames).toEqual([second, third, fourth].toSorted());

    await archive.getByRole("button", { name: /^Archived/ }).click();
    await archived(second).click(shift);
    await archived(third).click(shift);
    await archived(third).click({ button: "right" });
    await item("Unarchive 2 missions").click();

    await expect.poll(archivedNames).toEqual([fourth]);
    await expect(selected).toHaveCount(0);

    await main.getByRole("button", { name: "Agents", exact: true }).click();
    await agent("Dev").click(shift);
    await project("Cellar").click(shift);
    await mission(second).click(shift);
    await archived(fourth).click(shift);

    await expect(selected).toHaveCount(4);

    await agent("Dev").click({ button: "right" });

    await expect(window.getByText("4 selected", { exact: true })).toBeVisible();
    await expect(item("Archive 2 items")).toBeVisible();
    await expect(item("Unarchive 1 mission")).toBeVisible();

    await capture(test.info().outputPath("mixed-menu.png"));
    await item("Delete 3 items").click();

    const deleting = window.getByRole("alertdialog", { name: "Delete 3 items permanently?" });

    await expect(deleting).toBeVisible();

    await capture(test.info().outputPath("mixed-delete.png"));
    await deleting.getByRole("button", { name: "Delete permanently", exact: true }).click();

    await expect
      .poll(async () => {
        const current = await snapshot(window);

        return [
          current.missions.map((entry) => entry.name).toSorted(),
          current.bots.some((bot) => bot.name === "Dev" && bot.archivedAt === null),
        ];
      })
      .toEqual([[first, third].toSorted(), false]);

    await project("Kitchen").click(shift);
    await project("Cellar").click(shift);
    await project("Cellar").click({ button: "right" });
    await item("Archive 2 projects").click();
    await window
      .getByRole("alertdialog", { name: "Archive 2 projects?" })
      .getByRole("button", { name: "Archive", exact: true })
      .click();

    await expect(project("Cellar")).toHaveCount(0);

    await window.getByRole("button", { name: "Undo", exact: true }).first().click();

    await expect(project("Cellar")).toBeVisible();
    await expect(project("Kitchen")).toBeVisible();
  });
});
