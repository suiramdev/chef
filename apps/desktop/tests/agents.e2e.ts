import { expect, test } from "@playwright/test";

import { chooseModel, createTeam, withModelDesktop } from "./model-fixture";
import { lastUserText, messageText, type ModelRequest } from "./model-server";
import { openAgentWork } from "./thinking";

const systemOf = (request: ModelRequest) =>
  request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");

test("agents are listed, added, edited and deleted in the sidebar; mentioning one in a mission with no agent keeps the mention, the default agent answers, and the agent answers read-only as a collaborator whose message the default agent then receives", async () => {
  test.setTimeout(150_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      (request) =>
        request.kind === "conversation" &&
        !/You are (Lead|Dev|Reviewer|Recruiter), /.test(systemOf(request)) &&
        lastUserText(request).includes("fixture:agents"),
      (_request, step) =>
        step === 0
          ? { toolCall: { name: "ask_mentioned_agent", arguments: { agent: "Dev" } } }
          : { text: "The pantry is tidy." },
    );

    fixture.server.script(
      (request) =>
        request.kind === "conversation" &&
        systemOf(request).includes("You are Dev, ") &&
        lastUserText(request).includes("fixture:agents"),
      () => ({ text: "The shelves look fine." }),
    );

    fixture.server.script(
      (request) =>
        request.kind === "conversation" &&
        !/You are (Lead|Dev|Reviewer|Recruiter), /.test(systemOf(request)) &&
        lastUserText(request).includes("Message from Dev:"),
      () => ({ text: "Thanks, Dev." }),
    );

    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const sidebar = window.getByRole("navigation", { name: "Main", exact: true });
    const agentRow = (name: string) => sidebar.getByRole("link", { name: new RegExp(`^${name},`) });

    const avatarOf = (row: ReturnType<typeof agentRow>) =>
      row.locator('[data-slot="agent-avatar"]');

    const team = ["Lead", "Dev", "Reviewer"];

    await expect(agentRow("Recruiter")).toHaveCount(0);

    await sidebar.getByRole("button", { name: "Agents", exact: true }).click();

    await expect(agentRow("Recruiter")).toBeVisible();

    for (const name of team) await expect(agentRow(name)).toHaveCount(0);

    await createTeam(window);

    for (const name of [...team, "Recruiter"]) await expect(agentRow(name)).toBeVisible();

    const avatars = await Promise.all(
      [...team, "Recruiter"].map((name) => avatarOf(agentRow(name)).getAttribute("data-avatar")),
    );

    expect(new Set(avatars).size, "each agent has an avatar of its own").toBe(4);

    await desktop.screenshot(test.info().outputPath("agents-sidebar.png"));

    const openAdding = sidebar.getByRole("button", { name: "Add agent", exact: true });
    const adding = window.getByRole("dialog", { name: "Add agent", exact: true });
    const next = adding.getByRole("button", { name: "Next", exact: true });
    const name = adding.getByLabel("Name", { exact: true });
    const title = adding.getByLabel("Title", { exact: true });

    await openAdding.click();

    await expect(name).toBeFocused();

    await window.keyboard.press("Escape");

    await expect(adding, "an untouched form closes without asking").toBeHidden();

    await openAdding.click();
    await next.click();

    await expect(adding.getByRole("alert")).toHaveText([
      "Give this agent a name.",
      "Give this agent a title, for example Software developer.",
    ]);

    await expect(name).toBeFocused();

    await name.fill("dev");
    await title.fill("Pastry chef");
    await title.press("Enter");

    await expect(adding.getByRole("alert")).toHaveText(
      "You already have an agent named dev. Choose another name.",
    );

    await name.fill("Baker");
    await window.keyboard.press("Escape");
    const discard = window.getByRole("alertdialog", { name: "Discard this agent?", exact: true });

    await discard.getByRole("button", { name: "Keep editing", exact: true }).click();

    await expect(name).toHaveValue("Baker");

    const accessories = adding.getByRole("radiogroup", { name: "Accessory", exact: true });
    const colors = adding.getByRole("radiogroup", { name: "Color", exact: true });
    const preview = adding.locator('[data-mood="idle"] [data-slot="agent-avatar"]');

    await expect(accessories.getByRole("radio", { checked: true })).toHaveCount(1);
    await expect(colors.getByRole("radio", { checked: true })).toHaveCount(1);

    const suggested = await preview.getAttribute("data-avatar");

    expect(avatars, "a new agent starts with an avatar nobody wears").not.toContain(suggested);

    await adding.getByRole("button", { name: "Random", exact: true }).click();

    await expect(preview).not.toHaveAttribute("data-avatar", suggested ?? "");

    await accessories.getByRole("radio", { name: "Glasses", exact: true }).click();
    await window.keyboard.press("ArrowLeft");
    await colors.getByRole("radio", { name: "Mustard", exact: true }).click();

    await expect(accessories.getByRole("radio", { checked: true })).toHaveAccessibleName(
      "Headphones",
    );

    await expect(colors.getByRole("radio", { checked: true })).toHaveAccessibleName("Mustard");
    await expect(preview).toHaveAttribute("data-avatar", "toque-edbe32-headphones");

    await desktop.screenshot(test.info().outputPath("agent-new-identity-swatch.png"));
    await adding.getByLabel("Custom color", { exact: true }).fill("#1d2b53");

    await expect(preview).toHaveAttribute("data-avatar", "toque-1d2b53-headphones");
    await expect(colors.getByRole("radio", { checked: true })).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("agent-new-identity.png"));
    await name.press("Enter");

    const description = adding.getByLabel("Description", { exact: true });

    await expect(description).toBeFocused();

    await description.fill("Bakes the release notes.");
    await adding
      .getByRole("textbox", { name: "Instructions", exact: true })
      .fill("Keep it short and sweet.");

    await expect(
      adding.getByRole("button", { name: "Use defaults and add", exact: true }),
    ).toBeVisible();

    await desktop.screenshot(test.info().outputPath("agent-new-purpose.png"));
    await next.click();
    await desktop.screenshot(test.info().outputPath("agent-new-capabilities.png"));

    await adding.getByRole("button", { name: /^Skills/ }).click();

    await expect(
      adding.getByRole("list", { name: "Skills", exact: true }).getByText("manage-agents"),
    ).toBeVisible();

    await expect(adding.getByRole("checkbox", { name: "manage-agents" })).toBeChecked();

    await desktop.screenshot(test.info().outputPath("agent-new-skills.png"));
    await adding.getByRole("button", { name: "Back", exact: true }).click();

    await expect(description).toHaveValue("Bakes the release notes.");

    await next.click();
    await adding.getByRole("button", { name: "Add agent", exact: true }).click();

    await expect(adding).toBeHidden();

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

    await expect(
      settings
        .getByRole("region", { name: "Skills", exact: true })
        .getByText(/^0 of \d+ selected$/),
    ).toBeVisible();

    await expect(saved).toBeVisible();

    await desktop.screenshot(test.info().outputPath("agent-settings-page.png"));
    await window.getByRole("link", { name: "Open agent", exact: true }).click();
    await window.getByRole("button", { name: "Agent sidebar", exact: true }).click();
    const about = window.getByRole("complementary", { name: "Agent sidebar", exact: true });

    await about.getByRole("tab", { name: "Details", exact: true }).click();

    await expect(about).toContainText("Asks before every command or file edit");
    await expect(about).toContainText("No skills");

    await sidebar.getByRole("button", { name: "Agents", exact: true }).click();

    await expect(agentRow("Baker")).toHaveAccessibleName("Baker, Head baker");
    await expect(avatarOf(agentRow("Baker"))).toHaveAttribute(
      "data-avatar",
      "toque-1d2b53-headphones",
    );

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
    await chooseModel(window);

    const prompt = window.getByLabel("Prompt", { exact: true });

    await prompt.click();
    await window.keyboard.type("@Dev");
    const mentions = window.getByRole("listbox", { name: "Context suggestions", exact: true });

    await expect(mentions.getByRole("group", { name: "Agents", exact: true })).toBeVisible();

    await mentions.getByRole("option", { name: /^Dev/ }).click();

    await expect(window.getByRole("button", { name: /^Agent: / })).toHaveCount(0);

    await window.keyboard.type("check the pantry fixture:agents");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    const reply = window.getByRole("article", { name: "Agent message", exact: true });

    await expect(reply.first()).toContainText("The pantry is tidy.", {
      timeout: 30_000,
    });

    await expect(reply.last()).toContainText("Thanks, Dev.", { timeout: 30_000 });

    await openAgentWork(window);
    const collaborator = window.getByRole("button", { name: "Message from Dev", exact: true });

    await expect(collaborator).toHaveAttribute("aria-expanded", "false", { timeout: 30_000 });

    await collaborator.click();

    await expect(window.getByRole("list", { name: "Message from Dev", exact: true })).toContainText(
      "The shelves look fine.",
    );

    await expect(reply.last()).toContainText("Thanks, Dev.", { timeout: 30_000 });

    const asked = window.getByRole("article", { name: "You message", exact: true }).first();
    const devMention = asked.locator('[data-slot="message-mention"][data-kind="agent"]');

    await expect(devMention).toHaveCount(1);
    await expect(devMention).toContainText("Dev");
    await expect(devMention.locator('[data-slot="agent-avatar"]')).toHaveAttribute(
      "data-avatar",
      (await avatarOf(agentRow("Dev")).getAttribute("data-avatar"))!,
    );

    await expect(window.getByRole("img", { name: /^Agent: / })).toHaveCount(0);
    await expect(window.getByRole("button", { name: /^Agent: / })).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("agents-thread.png"));

    const agentRequests = fixture.server
      .conversationRequests()
      .filter((request) => /You are (Lead|Dev|Reviewer|Recruiter), /.test(systemOf(request)));

    expect(agentRequests.length, "the mentioned agent gets a turn").toBeGreaterThan(0);
    expect(
      agentRequests.every((request) =>
        systemOf(request).includes(
          "You are Dev, Software developer, a collaborator in this Chef mission",
        ),
      ),
      "only the mentioned agent answers, as a collaborator",
    ).toBe(true);
  });
});

test("right-clicking an agent in the sidebar or Settings opens a menu that edits or deletes it", async () => {
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();

    await createTeam(window);

    await window.emulateMedia({ reducedMotion: "reduce" });
    const sidebar = window.getByRole("navigation", { name: "Main", exact: true });
    const agentRow = (name: string) => sidebar.getByRole("link", { name: new RegExp(`^${name},`) });
    const menuItem = (name: string) => window.getByRole("menuitem", { name, exact: true });
    const confirmDelete = (name: string) =>
      window
        .getByRole("alertdialog", { name: `Delete ${name}?`, exact: true })
        .getByRole("button", { name: "Delete agent", exact: true })
        .click();

    await sidebar.getByRole("button", { name: "Agents", exact: true }).click();
    await agentRow("Reviewer").click({ button: "right" });

    await expect(menuItem("Edit agent")).toBeVisible();

    await desktop.screenshot(test.info().outputPath("agent-sidebar-menu.png"));
    await menuItem("Delete agent").click();
    await confirmDelete("Reviewer");

    await expect(agentRow("Reviewer")).toHaveCount(0);

    await agentRow("Dev").click({ button: "right" });
    await menuItem("Edit agent").click();

    await expect(window.getByRole("form", { name: "Dev settings", exact: true })).toBeVisible();

    await window.evaluate(() => {
      location.hash = "/settings/agents/new";
    });

    const agents = window.getByRole("list", { name: "Agents", exact: true });
    const page = window.locator("#main-content");
    const adding = window.getByRole("dialog", { name: "Add agent", exact: true });

    await page.getByRole("button", { name: "Add agent", exact: true }).click();
    await adding.getByLabel("Name", { exact: true }).fill("Porter");
    await adding.getByLabel("Title", { exact: true }).fill("Dishwasher");
    await adding.getByRole("button", { name: "Next", exact: true }).click();
    await adding.getByRole("button", { name: "Use defaults and add", exact: true }).click();

    await expect(window.getByRole("form", { name: "Porter settings", exact: true })).toBeVisible();

    await window.evaluate(() => {
      location.hash = "/settings/agents";
    });

    const row = (name: string) => agents.getByRole("link", { name, exact: true });

    await row("Lead").click({ button: "right" });

    await expect(menuItem("Edit agent")).toBeVisible();

    await desktop.screenshot(test.info().outputPath("agent-settings-menu.png"));
    await menuItem("Delete agent").click();
    await confirmDelete("Lead");

    await expect(row("Lead")).toHaveCount(0);

    await row("Dev").click({ button: "right" });
    await menuItem("Edit agent").click();

    await expect(window.getByRole("form", { name: "Dev settings", exact: true })).toBeVisible();
  });
});
