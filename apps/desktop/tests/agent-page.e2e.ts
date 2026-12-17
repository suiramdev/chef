import { expect, test } from "@playwright/test";

import { withPiDesktop } from "./pi-fixture";
import { lastUserText, messageText, type PiModelRequest } from "./pi-model-server";

const systemOf = (request: PiModelRequest) =>
  request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");

test("an agent's page shows who it is, starts a mission it owns in a Project, counts that mission in its own overview, and edits or deletes the agent", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script(
      (request) =>
        request.kind === "conversation" &&
        systemOf(request).includes("You are Dev, ") &&
        lastUserText(request).includes("fixture:agent-page"),
      () => ({ text: "Dish plated." }),
    );

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });

    const created = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Kitchen", sources: [] }),
    );

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    const sidebar = window.getByRole("navigation", { name: "Main", exact: true });
    const devRow = sidebar.getByRole("link", { name: /^Dev,/ });

    await devRow.click();

    await expect(window.getByRole("heading", { level: 1, name: "Dev", exact: true })).toBeVisible();
    await expect(devRow).toHaveAttribute("aria-current", "page");
    await expect(window.getByRole("tab", { selected: true })).toHaveAccessibleName(/Dev/);

    const about = window.getByRole("region", { name: "About Dev", exact: true });

    await expect(window.getByText("Software developer", { exact: true })).toBeVisible();
    await expect(about).toContainText("Implements features and fixes bugs across the codebase.");
    await expect(about).toContainText("Pi’s default, Fixture Opus");
    await expect(about).toContainText("Every Project, and missions outside Projects");
    await expect(about).toContainText("Follows the mission’s approval mode");

    const project = window.getByRole("combobox", { name: "Project", exact: true });

    await expect(project).toHaveText("Kitchen");

    await project.click();

    await expect(window.getByRole("option", { name: /^No project/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await desktop.screenshot(test.info().outputPath("agent-page-projects.png"));
    await window.keyboard.press("Escape");

    const overview = window.getByRole("region", { name: "Overview", exact: true });
    const stat = (label: string) =>
      overview
        .getByRole("term")
        .filter({ hasText: new RegExp(`^${label}$`) })
        .locator("xpath=following-sibling::dd[1]");

    await expect(stat("Prompts to Dev")).toHaveText("0");

    await desktop.screenshot(test.info().outputPath("agent-page.png"));

    const prompt = window.getByRole("combobox", { name: "Prompt", exact: true });

    await expect(prompt).toHaveAttribute("aria-placeholder", /^What should Dev work on\?/);

    await prompt.click();
    await window.keyboard.type("plate the dish fixture:agent-page");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    const reply = window.getByRole("article", { name: "Dev message", exact: true });

    await expect(reply).toContainText("Dish plated.", { timeout: 30_000 });
    await expect(window.getByRole("link", { name: "Agent: Dev", exact: true })).toBeVisible();
    await expect(window.getByRole("button", { name: /^Agent: / })).toHaveCount(0);

    expect(
      pi.server
        .conversationRequests()
        .every((request) => systemOf(request).includes("You are Dev, ")),
      "Pi stays out of a mission started from an agent's page",
    ).toBe(true);

    await window.getByRole("tab", { name: /Dev/ }).click();

    await expect(prompt).toHaveText("");
    await expect(stat("Prompts to Dev")).toHaveText("1");
    await expect(stat("Missions joined")).toHaveText("1");

    await overview.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("agent-page-overview.png"));

    await window.getByRole("link", { name: "Edit agent", exact: true }).click();
    const editing = window.getByRole("form", { name: "Dev settings", exact: true });

    await editing.getByLabel("Title", { exact: true }).fill("Line cook");
    await editing.getByRole("switch", { name: "Always ask before acting" }).click();

    await expect(editing.getByRole("switch", { name: "Always ask before acting" })).toBeChecked();
    await expect(
      window.getByRole("status").filter({ hasText: "All changes saved." }),
    ).toBeVisible();

    await window.getByRole("link", { name: "Open agent", exact: true }).click();

    await expect(about).toContainText("Asks before every command or file edit");
    await expect(window.getByText("Line cook", { exact: true }).first()).toBeVisible();
    await expect(devRow).toHaveAccessibleName("Dev, Line cook");

    await window.getByRole("button", { name: "Delete agent", exact: true }).click();
    await window
      .getByRole("alertdialog", { name: "Delete Dev?", exact: true })
      .getByRole("button", { name: "Delete agent", exact: true })
      .click();

    await expect(window.getByRole("region", { name: "New mission", exact: true })).toBeVisible();
    await expect(devRow).toHaveCount(0);
    await expect(window.getByRole("tab", { name: /Dev/ })).toHaveCount(0);
  });
});
