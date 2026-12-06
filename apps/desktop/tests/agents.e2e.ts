import { expect, test } from "@playwright/test";

import { choosePi, withPiDesktop } from "./pi-fixture";
import { lastUserText, messageText, type PiModelRequest } from "./pi-model-server";

const systemOf = (request: PiModelRequest) =>
  request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");

test("agents are listed, added, edited and deleted in the sidebar; mentioning one spawns its reply in the chat, its discussion with another agent stays folded until opened, and follow-ups keep going to the same agent until another is picked or replied to", async () => {
  test.setTimeout(150_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script(
      (request) =>
        request.kind === "conversation" &&
        systemOf(request).includes("You are Dev, ") &&
        lastUserText(request).includes("fixture:agents"),
      (_request, step) =>
        step === 0
          ? {
              toolCall: {
                name: "ask_agent",
                arguments: { agent: "Reviewer", message: "Is the pantry tidy?" },
              },
            }
          : step === 1
            ? {
                toolCall: {
                  name: "ask_agent",
                  arguments: { agent: "Reviewer", message: "And the spice rack?" },
                },
              }
            : { text: "Reviewer checked it: the pantry is tidy." },
    );

    pi.server.script(
      (request) =>
        systemOf(request).includes("You are Reviewer, ") &&
        lastUserText(request).includes("Is the pantry tidy?"),
      () => ({ text: "Tidy enough, shelves labelled." }),
    );

    pi.server.script(
      (request) =>
        systemOf(request).includes("You are Reviewer, ") &&
        lastUserText(request).includes("And the spice rack?"),
      () => ({ text: "Alphabetised." }),
    );

    pi.server.script(
      (request) =>
        systemOf(request).includes("You are Dev, ") &&
        lastUserText(request).includes("And the fridge?"),
      () => ({ text: "The fridge is cold." }),
    );

    pi.server.script(
      (request) =>
        !/You are (Dev|Reviewer), /.test(systemOf(request)) &&
        lastUserText(request).includes("Pi, take over"),
      () => ({ text: "Pi on it." }),
    );

    pi.server.script(
      (request) =>
        systemOf(request).includes("You are Dev, ") &&
        JSON.stringify(request.messages.at(-1)).includes("And the freezer?"),
      () => ({ text: "The freezer is frosty." }),
    );

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const sidebar = window.getByRole("navigation", { name: "Main", exact: true });
    const agentRow = (name: string) => sidebar.getByRole("link", { name: new RegExp(`^${name},`) });

    const avatarOf = (row: ReturnType<typeof agentRow>) =>
      row.locator('[data-slot="agent-avatar"]');

    const starters = ["Lead", "Dev", "Reviewer", "Eggbot"];
    const collapsed = sidebar.getByRole("list", { name: "Agents", exact: true });

    await expect(collapsed.getByRole("link")).toHaveCount(3);
    await expect(collapsed.getByRole("listitem", { name: "1 more agent", exact: true })).toHaveText(
      "+1",
    );

    await sidebar.getByRole("button", { name: "Expand agents", exact: true }).click();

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
      "Agent: Dev",
    );

    await window.keyboard.type("check the pantry fixture:agents");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    const reply = window.getByRole("article", { name: "Dev message", exact: true });

    await expect(reply).toContainText("Reviewer checked it: the pantry is tidy.", {
      timeout: 30_000,
    });

    await expect(reply.locator('[data-slot="message-author"]')).toHaveText("Dev");

    const asked = window.getByRole("article", { name: "You message", exact: true }).first();
    const devMention = asked.locator('[data-slot="message-mention"][data-kind="agent"]');

    await expect(devMention).toHaveCount(1);
    await expect(devMention).toContainText("Dev");
    await expect(devMention.locator('[data-slot="agent-avatar"]')).toHaveAttribute(
      "data-avatar",
      (await avatarOf(agentRow("Dev")).getAttribute("data-avatar"))!,
    );

    const trace = window.getByRole("region", { name: "Dev activity", exact: true });
    const toggle = trace.getByRole("button", { name: /^Worked for / });

    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toContainText("Reviewer");
    await expect(trace.getByText("Tidy enough, shelves labelled.")).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("agents-thread-folded.png"));

    await toggle.click();

    await expect(trace.getByText(/^(Asking|Asked) another agent$/)).toHaveCount(0);
    await expect(
      trace.getByText(/^Talked to Reviewer/),
      "each ask is a step of its own",
    ).toHaveCount(2);

    await expect(
      window.getByRole("log", { name: /^Conversation between/ }),
      "the exchange is read in Activity, not in the chat",
    ).toHaveCount(0);

    const panel = window.getByRole("complementary", { name: "Agent conversation", exact: true });
    const conversation = panel.getByRole("log", {
      name: "Conversation between Dev and Reviewer",
      exact: true,
    });

    for (const [question, answer] of [
      ["Is the pantry tidy?", "Tidy enough, shelves labelled."],
      ["And the spice rack?", "Alphabetised."],
    ]) {
      await trace
        .locator('[data-slot="hand-offs"]')
        .getByRole("button", { name: new RegExp(question!.replace("?", "\\?")) })
        .first()
        .click();

      await expect(conversation).toContainText(question!);
      await expect(conversation).toContainText(answer!);
      await expect(
        conversation.locator('[data-slot="agent-trace-message-author"]').first(),
      ).toHaveText("Dev");

      await panel.getByRole("button", { name: "Back to Activity", exact: true }).click();
    }

    await desktop.screenshot(test.info().outputPath("agents-thread-open.png"));

    expect(
      pi.server
        .conversationRequests()
        .every((request) => /You are (Dev|Reviewer), /.test(systemOf(request))),
      "Pi stays out of a message that mentions another agent",
    ).toBe(true);

    const recipient = window.getByRole("button", { name: /^Agent: / });
    const message = window.getByRole("combobox", { name: "Message", exact: true });

    await expect(recipient).toHaveAccessibleName("Agent: Dev");
    await expect(message).toHaveAttribute("aria-placeholder", /^Message Dev…/);

    await message.click();
    await window.keyboard.type("And the fridge?");
    await window.keyboard.press("Enter");

    await expect(window.getByRole("article", { name: "Dev message" }).last()).toContainText(
      "The fridge is cold.",
      { timeout: 30_000 },
    );

    const sent = window.getByRole("article", { name: "You message", exact: true }).last();

    await expect(sent.locator('[data-slot="message-recipients"]')).toHaveCount(0);

    await expect(recipient).toHaveAccessibleName("Agent: Dev");

    await recipient.click();
    await window.getByRole("menuitemradio", { name: /^Chef/ }).click();

    await expect(window.getByRole("menuitemradio")).toHaveCount(0);
    await expect(recipient).toHaveAccessibleName("Agent: Chef");

    await message.click();
    await window.keyboard.type("Pi, take over");
    await window.keyboard.press("Enter");

    const piReply = window.getByRole("article").filter({ hasText: "Pi on it." });

    await expect(piReply).toHaveCount(1, { timeout: 30_000 });

    const dividers = window.getByRole("separator", { name: /^Now talking with / });

    await expect(dividers.last()).not.toHaveAccessibleName(/^Now talking with Pi/);
    await expect(piReply.getByText("Pi", { exact: true })).toHaveCount(0);

    await piReply.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("agents-divider-pi.png"));

    await expect(recipient).toHaveAccessibleName("Agent: Chef");

    const devReply = window.getByRole("article", { name: "Dev message" }).last();

    await devReply.hover();
    await devReply.getByRole("button", { name: "Reply", exact: true }).click();

    await expect(recipient).toHaveAccessibleName("Agent: Dev");
    await expect(message).toBeFocused();
    await expect(message).toContainText("The fridge is cold.");

    await window.keyboard.type("And the freezer?");
    await window.keyboard.press("Enter");

    await expect(window.getByRole("article", { name: "Dev message" }).last()).toContainText(
      "The freezer is frosty.",
      { timeout: 30_000 },
    );

    await expect(dividers.last()).toHaveAccessibleName("Now talking with Dev");

    await desktop.screenshot(test.info().outputPath("agents-recipients.png"));
  });
});
