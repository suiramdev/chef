import { expect, test } from "@playwright/test";

import { choosePi, withPiDesktop } from "./pi-fixture";
import { lastUserText, messageText, type PiModelRequest } from "./pi-model-server";

const systemOf = (request: PiModelRequest) =>
  request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");

test("agents are listed, added, edited and deleted in the sidebar; mentioning one in a mission with no agent keeps the mention but plain Pi answers", async () => {
  test.setTimeout(150_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script(
      (request) =>
        request.kind === "conversation" &&
        !/You are (Lead|Dev|Reviewer|Eggbot), /.test(systemOf(request)) &&
        lastUserText(request).includes("fixture:agents"),
      () => ({ text: "The pantry is tidy." }),
    );

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const sidebar = window.getByRole("navigation", { name: "Main", exact: true });
    const agentRow = (name: string) => sidebar.getByRole("link", { name: new RegExp(`^${name},`) });

    const avatarOf = (row: ReturnType<typeof agentRow>) =>
      row.locator('[data-slot="agent-avatar"]');

    const starters = ["Lead", "Dev", "Reviewer", "Eggbot"];

    await expect(agentRow("Lead")).toHaveCount(0);

    await sidebar.getByRole("button", { name: "Agents", exact: true }).click();

    for (const name of starters) await expect(agentRow(name)).toBeVisible();

    const starterAvatars = await Promise.all(
      starters.map((name) => avatarOf(agentRow(name)).getAttribute("data-avatar")),
    );

    expect(new Set(starterAvatars).size, "each starter agent has an avatar of its own").toBe(4);

    await desktop.screenshot(test.info().outputPath("agents-sidebar.png"));

    await sidebar.getByRole("link", { name: "Add agent", exact: true }).click();
    const adding = window.getByRole("form", { name: "Add agent", exact: true });

    await adding.getByRole("button", { name: "Add agent", exact: true }).click();

    await expect(adding.getByRole("alert")).toHaveText("Give this agent a name.");
    await expect(adding.getByLabel("Name", { exact: true })).toBeFocused();

    await adding.getByLabel("Name", { exact: true }).fill("Baker");
    await adding.getByLabel("Title", { exact: true }).fill("Pastry chef");
    await adding.getByLabel("Description", { exact: true }).fill("Bakes the release notes.");
    await adding
      .getByRole("textbox", { name: "Instructions", exact: true })
      .fill("Keep it short and sweet.");

    const avatars = adding.getByRole("radiogroup", { name: "Avatar", exact: true });
    const chosen = avatars.getByRole("radio", { checked: true });

    await expect(chosen).toHaveCount(1);

    const suggested = await chosen
      .locator('[data-slot="agent-avatar"]')
      .getAttribute("data-avatar");

    expect(starterAvatars, "a new agent starts with an avatar nobody wears").not.toContain(
      suggested,
    );

    await adding.getByRole("button", { name: "Random", exact: true }).click();

    await expect(chosen.locator('[data-slot="agent-avatar"]')).not.toHaveAttribute(
      "data-avatar",
      suggested ?? "",
    );

    await avatars.getByRole("radio", { name: "Cat", exact: true }).click();

    await expect(chosen).toHaveAccessibleName("Cat");

    await adding.getByRole("button", { name: /^Skills/ }).click();

    await expect(
      adding.getByRole("list", { name: "Skills", exact: true }).getByText("manage-agents"),
    ).toBeVisible();

    await expect(adding.getByRole("checkbox", { name: "manage-agents" })).toBeChecked();

    await desktop.screenshot(test.info().outputPath("agent-new-page.png"));
    await adding.getByRole("button", { name: "Add agent", exact: true }).click();

    const settings = window.getByRole("form", { name: "Baker settings", exact: true });
    const saved = window.getByRole("status").filter({ hasText: "All changes saved." });

    await expect(settings.getByRole("textbox", { name: "Instructions", exact: true })).toHaveValue(
      "Keep it short and sweet.",
    );

    await settings.getByRole("button", { name: /^Skills/ }).click();

    await expect(settings.getByRole("checkbox", { name: "manage-agents" })).toBeChecked();

    await settings.getByLabel("Title", { exact: true }).fill("Head baker");
    await settings.getByLabel("Title", { exact: true }).press("Enter");

    await expect(saved).toBeVisible();

    await settings.getByRole("switch", { name: "Always ask before acting" }).click();
    const checkedSkills = settings
      .getByRole("list", { name: "Skills", exact: true })
      .getByRole("checkbox", { checked: true });

    while ((await checkedSkills.count()) > 0) await checkedSkills.first().uncheck();

    await expect(settings.getByRole("button", { name: /^Skills/ })).toContainText(
      /0 of \d+ selected$/,
    );

    await expect(saved).toBeVisible();

    await desktop.screenshot(test.info().outputPath("agent-settings-page.png"));
    await window.getByRole("link", { name: "Open agent", exact: true }).click();
    const about = window.getByRole("region", { name: "About Baker", exact: true });

    await expect(about).toContainText("Asks before every command or file edit");
    await expect(about).toContainText("No skills");
    await expect(agentRow("Baker")).toHaveAccessibleName("Baker, Head baker");
    await expect(avatarOf(agentRow("Baker"))).toHaveAttribute("data-avatar", "cat");

    await agentRow("Baker").hover();
    await sidebar.getByRole("button", { name: "More actions for Baker", exact: true }).click();
    await window.getByRole("menuitem", { name: "Delete agent", exact: true }).click();
    const confirm = window.getByRole("alertdialog", { name: "Delete Baker?", exact: true });

    await confirm.getByRole("button", { name: "Delete agent", exact: true }).click();

    await expect(agentRow("Baker")).toHaveCount(0);

    const created = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Agents", sources: [] }),
    );

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await choosePi(window);

    const prompt = window.getByLabel("Prompt", { exact: true });

    await prompt.click();
    await window.keyboard.type("@Dev");
    const mentions = window.getByRole("listbox", { name: "Context suggestions", exact: true });

    await expect(mentions.getByRole("group", { name: "Agents", exact: true })).toBeVisible();

    await mentions.getByRole("option", { name: /^Dev/ }).click();

    await expect(window.getByRole("button", { name: /^Agent: / })).toHaveAccessibleName(
      "Agent: No agent",
    );

    await window.keyboard.type("check the pantry fixture:agents");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    const reply = window.getByRole("article", { name: "Pi message", exact: true });

    await expect(reply).toContainText("The pantry is tidy.", {
      timeout: 30_000,
    });

    await expect(reply.locator('[data-slot="message-author"]')).toHaveCount(0);
    await expect(window.getByRole("article", { name: "Dev message", exact: true })).toHaveCount(0);

    const asked = window.getByRole("article", { name: "You message", exact: true }).first();
    const devMention = asked.locator('[data-slot="message-mention"][data-kind="agent"]');

    await expect(devMention).toHaveCount(1);
    await expect(devMention).toContainText("Dev");
    await expect(devMention.locator('[data-slot="agent-avatar"]')).toHaveAttribute(
      "data-avatar",
      (await avatarOf(agentRow("Dev")).getAttribute("data-avatar"))!,
    );

    await expect(window.getByRole("img", { name: "Agent: No agent", exact: true })).toBeVisible();
    await expect(window.getByRole("button", { name: /^Agent: / })).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("agents-thread.png"));

    expect(
      pi.server
        .conversationRequests()
        .every((request) => !/You are (Lead|Dev|Reviewer|Eggbot), /.test(systemOf(request))),
      "a mention doesn't make another agent answer",
    ).toBe(true);
  });
});
