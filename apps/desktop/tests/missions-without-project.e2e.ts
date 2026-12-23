import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withPiDesktop } from "./pi-fixture";
import { lastUserText } from "./pi-model-server";

async function storedMissions(window: Page) {
  const reply = await window.evaluate(() => globalThis.window.chef.request({ type: "snapshot" }));

  if (reply.type !== "snapshot") throw new Error(`Expected a snapshot: ${reply.type}`);
  return reply.snapshot.missions;
}

function sidebar(window: Page) {
  const navigation = window.getByRole("navigation", { name: "Main", exact: true });

  return {
    navigation,
    byProject: navigation.getByRole("list", { name: "Missions by project", exact: true }),
    byActivity: navigation.getByRole("list", { name: "Missions by activity", exact: true }),
    more: navigation.getByRole("button", { name: "More actions for Missions", exact: true }),
    mission: (id: string) => navigation.locator(`a[href="/missions/${id}"]`),
  };
}

async function startMission(window: Page, prompt: string) {
  const before = new Set((await storedMissions(window)).map((mission) => mission.id));

  await window.getByLabel("Prompt", { exact: true }).fill(prompt);
  await window.getByRole("button", { name: "Start mission", exact: true }).click();

  await expect(window.getByRole("status").filter({ hasText: /^Response complete$/ })).toBeVisible();

  const started = (await storedMissions(window)).find((mission) => !before.has(mission.id));

  if (!started) throw new Error("Expected a new Mission");
  return started;
}

test("Missions with and without a Project share one sidebar section sorted by project or activity", async () => {
  test.setTimeout(150_000);
  await withPiDesktop(async (desktop, pi) => {
    let { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    let side = sidebar(window);
    const projectChoice = window.getByRole("combobox", { name: "Project", exact: true });

    await expect(side.navigation.getByText("Missions", { exact: true })).toBeVisible();
    await expect(side.navigation.getByText("No missions yet", { exact: true })).toBeVisible();
    await expect(side.navigation.getByText(/chat/i)).toHaveCount(0);
    await expect(projectChoice).toHaveText("No project");

    const dinner = await startMission(window, "Plan a dinner menu.");

    expect(dinner.projectId).toBeNull();
    expect(dinner.workspaces).toEqual([]);

    const prompt = pi.server.requests.findLast((request) => request.kind === "conversation");

    expect(prompt && lastUserText(prompt)).toContain("this Mission isn't attached to any Project");

    const noProject = side.byProject.getByRole("button", { name: "No project", exact: true });

    await expect(noProject).toHaveAttribute("aria-expanded", "true");
    await expect(
      side.byProject
        .getByRole("listitem")
        .filter({ has: window.getByRole("button", { name: "No project", exact: true }) })
        .locator(`a[href="/missions/${dinner.id}"]`),
    ).toBeVisible();

    await expect(side.mission(dinner.id)).toHaveAttribute("aria-current", "page");

    await side.navigation.getByRole("button", { name: "Add project", exact: true }).click();
    const drawer = window.getByRole("dialog", { name: "Add project", exact: true });

    await expect(drawer).toBeVisible();

    await window.keyboard.press("Escape");

    await expect(drawer).toBeHidden();

    const created = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Pantry", sources: [] }),
    );

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    const pantry = side.byProject.getByRole("button", { name: "Pantry", exact: true });

    await expect(pantry).toBeVisible();

    await side.navigation.getByRole("link", { name: "New mission", exact: true }).click();

    await expect(projectChoice).toHaveText("Pantry");

    const stock = await startMission(window, "Stock the pantry.");

    expect(stock.projectId).toBe(created.projectId);
    await expect(pantry).toHaveAttribute("aria-expanded", "true");
    await expect(
      side.byProject
        .getByRole("listitem")
        .filter({ has: window.getByRole("button", { name: "Pantry", exact: true }) })
        .locator(`a[href="/missions/${stock.id}"]`),
    ).toBeVisible();

    await expect(side.mission(stock.id)).toHaveAttribute("aria-current", "page");
    await expect(side.mission(dinner.id)).toBeVisible();

    await side.more.click();
    await window.getByRole("menuitem", { name: "Sort by", exact: true }).click();

    await expect(
      window.getByRole("menuitemradio", { name: "Project", exact: true }),
    ).toHaveAttribute("aria-checked", "true");

    await window.getByRole("menuitemradio", { name: "Activity", exact: true }).click();

    await expect(side.byProject).toHaveCount(0);

    const today = side.byActivity.getByRole("button", { name: /^Today/ });
    const ordered = side.byActivity.getByRole("link");

    await expect(
      side.byActivity.getByRole("button", { name: /^(Today|Yesterday|Previous|Older)/ }),
    ).toHaveCount(1);

    await expect(today).toHaveAttribute("aria-expanded", "true");
    await expect(ordered).toHaveCount(2);

    await today.click();

    await expect(today).toHaveAttribute("aria-expanded", "false");
    await expect(ordered).toHaveCount(0);

    await today.press("Enter");

    await expect(today).toHaveAttribute("aria-expanded", "true");
    await expect(ordered).toHaveCount(2);
    await expect(ordered.nth(0)).toHaveAttribute("href", `/missions/${stock.id}`);
    await expect(ordered.nth(0)).toHaveAccessibleDescription(/^Pantry · /);
    await expect(ordered.nth(1)).toHaveAccessibleDescription(/^No project · /);

    await side.mission(dinner.id).click();
    const message = window.getByRole("combobox", { name: "Message", exact: true });

    await expect(window.getByText("Plan a dinner menu.", { exact: true })).toBeVisible();
    await expect(message).toBeEnabled();

    await message.fill("Make it vegetarian.");

    await expect(message).toHaveText("Make it vegetarian.");

    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(window.getByRole("article", { name: "Pi message", exact: true })).toHaveCount(2);
    await expect(ordered.nth(0)).toHaveAttribute("href", `/missions/${dinner.id}`);

    await desktop.screenshot(test.info().outputPath("missions-by-activity.png"));
    await desktop.close();
    await desktop.stopDaemon();
    ({ window } = await pi.launch());
    side = sidebar(window);

    await expect(side.byActivity.getByRole("link")).toHaveCount(2);

    await side.more.click();
    await window.getByRole("menuitem", { name: "Sort by", exact: true }).click();
    await window.getByRole("menuitemradio", { name: "Pull request status", exact: true }).click();
    const byStatus = side.navigation.getByRole("list", {
      name: "Missions by pull request status",
      exact: true,
    });

    const withoutRequest = byStatus.getByRole("button", { name: /^No pull request/ });

    await expect(side.byActivity).toHaveCount(0);
    await expect(withoutRequest).toHaveAttribute("aria-expanded", "true");
    await expect(byStatus.getByRole("link")).toHaveCount(2);
    await expect(byStatus.getByRole("link").nth(0)).toHaveAttribute(
      "href",
      `/missions/${dinner.id}`,
    );

    await withoutRequest.click();

    await expect(byStatus.getByRole("link")).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("missions-by-status.png"));
    await withoutRequest.click();
    await side.more.click();
    await window.getByRole("menuitem", { name: "Sort by", exact: true }).click();
    await window.getByRole("menuitemradio", { name: "Project", exact: true }).click();

    await expect(byStatus).toHaveCount(0);
    await expect(
      side.byProject.getByRole("button", { name: "No project", exact: true }),
    ).toBeVisible();

    await expect(side.byProject.getByRole("button", { name: "Pantry", exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("missions-by-project.png"));
  });
});

test("The Missions More menu starts a mission, adds a project and sorts the missions", async () => {
  await withPiDesktop(async (desktop, pi) => {
    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const side = sidebar(window);
    const drawer = window.getByRole("dialog", { name: "Add project", exact: true });
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await side.more.click();
    await window.getByRole("menuitem", { name: "Add a project", exact: true }).click();

    await expect(drawer).toBeVisible();
    await expect(drawer.locator(":focus")).toHaveCount(1);

    await window.keyboard.press("Escape");

    await expect(drawer).toBeHidden();
    await expect(side.more).toBeFocused();

    await side.navigation.getByRole("link", { name: "Drafts", exact: true }).click();

    await expect(form).toBeHidden();

    await side.more.press("Enter");
    await window.getByRole("menuitem", { name: "New mission", exact: true }).click();

    await expect(form).toBeVisible();

    await side.more.click();
    await window.getByRole("menuitem", { name: "Sort by", exact: true }).click();
    await window.getByRole("menuitemradio", { name: "Activity", exact: true }).click();
    await side.more.click();
    await window.getByRole("menuitem", { name: "Sort by", exact: true }).click();

    await expect(
      window.getByRole("menuitemradio", { name: "Activity", exact: true }),
    ).toHaveAttribute("aria-checked", "true");

    await desktop.screenshot(test.info().outputPath("missions-more-menu.png"));
    await window.keyboard.press("Escape");
    await window.keyboard.press("Escape");

    await expect(window.getByRole("menu")).toHaveCount(0);

    await side.more.press("Enter");
    await window.getByRole("menuitem", { name: "Sort by", exact: true }).press("ArrowRight");
    await window
      .getByRole("menuitemradio", { name: "Pull request status", exact: true })
      .press("Enter");

    await expect(window.getByRole("menu")).toHaveCount(0);

    await side.more.click();
    await window.getByRole("menuitem", { name: "Sort by", exact: true }).click();

    await expect(
      window.getByRole("menuitemradio", { name: "Pull request status", exact: true }),
    ).toHaveAttribute("aria-checked", "true");

    await desktop.screenshot(test.info().outputPath("missions-sort-options.png"));
  });
});
