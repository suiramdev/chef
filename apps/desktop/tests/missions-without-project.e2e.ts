import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { createTeam, withModelDesktop } from "./model-fixture";
import { systemText } from "./model-server";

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
  await withModelDesktop(async (desktop, fixture) => {
    let { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    let side = sidebar(window);
    const projectChoice = window.getByRole("combobox", { name: "Project", exact: true });

    await expect(side.navigation.getByText("Missions", { exact: true })).toBeVisible();
    await expect(side.navigation.getByText("No missions yet", { exact: true })).toBeVisible();
    await expect(side.navigation.getByText(/chat/i)).toHaveCount(0);
    await expect(projectChoice).toHaveText("without a project");

    const dinner = await startMission(window, "Plan a dinner menu.");

    expect(dinner.projectId).toBeNull();
    expect(dinner.workspaces).toEqual([]);

    const prompt = fixture.server.requests.findLast((request) => request.kind === "conversation");

    expect(prompt && systemText(prompt)).toContain("this Mission isn't attached to any Project");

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

    await expect(window.getByRole("article", { name: "Agent message", exact: true })).toHaveCount(
      2,
    );

    await expect(ordered.nth(0)).toHaveAttribute("href", `/missions/${dinner.id}`);

    await desktop.screenshot(test.info().outputPath("missions-by-activity.png"));
    await desktop.close();
    await desktop.stopDaemon();
    ({ window } = await fixture.launch());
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
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();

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

test("The Missions More menu hides and shows agent missions and each project, and remembers the choice", async () => {
  test.setTimeout(150_000);
  await withModelDesktop(async (desktop, fixture) => {
    let { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await createTeam(window);
    let side = sidebar(window);
    const toggle = (name: string) => window.getByRole("menuitemcheckbox", { name, exact: true });

    const projectsMenu = () => window.getByRole("menuitem", { name: "Projects", exact: true });
    const cellar = () => side.byProject.getByRole("button", { name: "Cellar", exact: true });

    const dinner = await startMission(window, "Plan a dinner menu.");

    for (const name of ["Cellar", "Pantry"]) {
      const created = await window.evaluate(
        (project) =>
          globalThis.window.chef.request({ type: "create-project", name: project, sources: [] }),
        name,
      );

      if (created.type !== "project-created") throw new Error("Expected a real Project");
    }

    const pantry = () => side.byProject.getByRole("button", { name: "Pantry", exact: true });

    await expect(pantry()).toBeVisible();

    await side.navigation.getByRole("link", { name: "New mission", exact: true }).click();

    const projectChoice = window.getByRole("combobox", { name: "Project", exact: true });

    await projectChoice.click();
    await window.getByRole("option", { name: "Pantry", exact: true }).click();

    await expect(projectChoice).toHaveText("Pantry");

    const stock = await startMission(window, "Stock the pantry.");

    await window.evaluate(async (missionId) => {
      const reply = await globalThis.window.chef.request({ type: "snapshot" });

      if (reply.type !== "snapshot") throw new Error("Expected a snapshot");
      await globalThis.window.chef.request({
        type: "hand-off-mission",
        missionId,
        ownerBotId: reply.snapshot.bots[0]!.id,
      });
    }, stock.id);

    await expect
      .poll(
        async () =>
          (await storedMissions(window)).find((mission) => mission.id === stock.id)?.ownerBotId,
      )
      .not.toBeNull();

    await expect(side.mission(stock.id)).toBeVisible();

    await side.more.click();

    await expect(toggle("Agent missions")).toBeChecked();
    await expect(toggle("Projects")).toHaveCount(0);

    await toggle("Agent missions").click();

    await expect(toggle("Agent missions")).not.toBeChecked();
    await expect(side.mission(stock.id)).toHaveCount(0);
    await expect(side.mission(dinner.id)).toHaveCount(1);
    await expect(side.navigation.getByText("Agent missions are hidden")).toHaveCount(1);

    await desktop.screenshot(test.info().outputPath("agent-missions-hidden.png"));

    await toggle("Agent missions").click();

    await expect(side.mission(stock.id)).toHaveCount(1);

    await projectsMenu().press("ArrowRight");

    await expect(toggle("Cellar")).toBeChecked();
    await expect(toggle("Pantry")).toBeChecked();

    await toggle("Pantry").press("Enter");

    await expect(toggle("Pantry")).not.toBeChecked();
    await expect(toggle("Cellar")).toBeChecked();
    await expect(side.mission(stock.id)).toHaveCount(0);
    await expect(side.mission(dinner.id)).toHaveCount(1);
    await expect(side.navigation.locator('[data-selection-key^="project:"]')).toHaveText([
      /^Cellar/,
    ]);

    await desktop.screenshot(test.info().outputPath("project-hidden.png"));

    await desktop.close();
    await desktop.stopDaemon();
    ({ window } = await fixture.launch());
    side = sidebar(window);

    await expect(side.mission(dinner.id)).toBeVisible();
    await expect(cellar()).toBeVisible();
    await expect(pantry()).toHaveCount(0);

    await side.more.click();

    await projectsMenu().click();

    await expect(toggle("Pantry")).not.toBeChecked();

    await toggle("Pantry").click();

    await expect(toggle("Pantry")).toBeChecked();

    await window.keyboard.press("Escape");
    await window.keyboard.press("Escape");

    await expect(pantry()).toBeVisible();
  });
});

test("Hide in a project's menus removes it from the sidebar, and the Projects menu stays usable with dozens of projects", async () => {
  test.setTimeout(150_000);
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const side = sidebar(window);
    const row = (name: string) => side.byProject.getByRole("button", { name, exact: true });
    const toggle = (name: string) => window.getByRole("menuitemcheckbox", { name, exact: true });
    const hide = window.getByRole("menuitem", { name: "Hide", exact: true });
    const longName = "Zucchini and every other vegetable of the long summer harvest";
    const names = [
      ...Array.from({ length: 49 }, (_, index) => `Project ${String(index + 1).padStart(2, "0")}`),
      longName,
    ];

    await window.evaluate(async (projects) => {
      for (const name of projects)
        await globalThis.window.chef.request({ type: "create-project", name, sources: [] });
    }, names);

    await window.evaluate(async () => {
      const reply = await globalThis.window.chef.request({ type: "snapshot" });

      if (reply.type !== "snapshot") throw new Error("Expected a snapshot");
      const canvas = document.createElement("canvas");

      canvas.width = 32;
      canvas.height = 32;
      const context = canvas.getContext("2d")!;

      context.fillStyle = "tomato";
      context.fillRect(0, 0, 32, 32);
      await globalThis.window.chef.request({
        type: "set-project-image",
        projectId: reply.snapshot.projects.find((project) => project.name === "Project 03")!.id,
        image: canvas.toDataURL("image/png"),
      });
    });

    await expect(row(longName)).toHaveCount(1);

    await row("Project 01").click({ button: "right" });
    await hide.click();

    await expect(row("Project 01")).toHaveCount(0);

    await window.getByRole("button", { name: "Undo", exact: true }).click();

    await expect(row("Project 01")).toBeVisible();

    await row("Project 02").hover();
    await side.navigation
      .getByRole("button", { name: "More actions for Project 02", exact: true })
      .click();

    await expect(window.getByRole("menuitem", { name: "Project settings" })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("project-menu-hide.png"));
    await hide.click();

    await expect(row("Project 02")).toHaveCount(0);

    await window.setViewportSize({ width: 800, height: 520 });
    await side.more.click();
    await window.getByRole("menuitem", { name: "Projects", exact: true }).press("ArrowRight");

    await expect(toggle("Project 01")).toBeChecked();
    await expect(toggle("Project 02")).not.toBeChecked();
    await expect(toggle("Project 03").locator("img")).toHaveAttribute("src", /^data:image\/png/);
    await expect(toggle("Project 02").locator("svg").first()).toBeVisible();
    await expect(window.getByRole("menuitemcheckbox", { name: /^(Project|Zucchini)/ })).toHaveCount(
      50,
    );

    await desktop.screenshot(test.info().outputPath("many-projects-top.png"));
    await window.keyboard.press("End");

    await expect(toggle(longName)).toBeFocused();
    await expect(toggle(longName)).toBeInViewport({ ratio: 1 });

    await desktop.screenshot(test.info().outputPath("many-projects-end.png"));
    await window.keyboard.type("Project 25");

    await expect(toggle("Project 25")).toBeFocused();
    await expect(toggle("Project 25")).toBeInViewport({ ratio: 1 });

    const overflow = await window.evaluate(() => ({
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      menus: [...document.querySelectorAll('[role="menu"]')].map((menu) => {
        const { top, left, right, bottom } = menu.getBoundingClientRect();

        return {
          inside: top >= 0 && left >= 0 && right <= innerWidth && bottom <= innerHeight,
          sideways: menu.scrollWidth - menu.clientWidth,
        };
      }),
    }));

    expect(overflow).toEqual({
      page: 0,
      menus: [
        { inside: true, sideways: 0 },
        { inside: true, sideways: 0 },
      ],
    });

    await window.keyboard.press("Escape");
    await window.keyboard.press("Escape");
    await row(longName).scrollIntoViewIfNeeded();

    await expect(row(longName)).toBeInViewport({ ratio: 1 });

    await desktop.screenshot(test.info().outputPath("many-projects-sidebar.png"));
    await window.setViewportSize({ width: 720, height: 520 });
    await window.getByRole("button", { name: "Toggle sidebar", exact: true }).click();
    await side.more.click();
    await window.getByRole("menuitem", { name: "Projects", exact: true }).press("ArrowRight");

    await expect(toggle("Project 01")).toBeFocused();

    await window.keyboard.press("End");

    await expect(toggle(longName)).toBeInViewport({ ratio: 1 });

    await desktop.screenshot(test.info().outputPath("many-projects-narrow.png"));
  });
});
