import { expect, test } from "@playwright/test";

import { chooseModel, withModelDesktop } from "./model-fixture";
import { lastUserText, messageText } from "./model-server";

test("message actions copy, quote, time and rewind prompts and responses", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const project = await window.evaluate(() =>
      globalThis.window.chef.request({
        type: "create-project",
        name: "Message actions",
        sources: [],
      }),
    );

    if (project.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const harness = window.getByRole("button", { name: /^Model: / });

    await expect(harness).toHaveAccessibleName(/^Model: OpenCode/);

    await chooseModel(window);
    await window.getByLabel("Prompt", { exact: true }).fill("Where is the flour?");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();
    const complete = window.getByRole("status").filter({ hasText: /^Response complete$/ });

    await expect(complete).toBeVisible();

    const composer = window.getByLabel("Message", { exact: true });
    await composer.fill("And the sugar?");
    await window.getByRole("button", { name: "Send message", exact: true }).click();
    const prompts = window.getByRole("article", { name: "You message", exact: true });
    const responses = window.getByRole("article", { name: "Agent message", exact: true });

    await expect(responses).toHaveCount(2);
    await expect(complete).toBeVisible();

    const firstResponse = responses.first().getByRole("toolbar", { name: "Message actions" });
    const sent = firstResponse.locator("time");

    await expect(sent).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}T/);
    await expect(sent).toHaveText(/\d{2}:\d{2}/);

    await responses.first().locator('[data-slot="message-bubble"]').hover();
    await desktop.screenshot(test.info().outputPath("message-actions.png"), responses.first());

    await prompts.first().locator('[data-slot="message-bubble"]').hover();
    await prompts.first().getByRole("button", { name: "Copy message", exact: true }).click();

    await expect(
      prompts.first().getByRole("button", { name: "Copied", exact: true }),
    ).toBeVisible();

    expect(await window.evaluate(() => navigator.clipboard.readText())).toBe("Where is the flour?");

    await responses.first().locator('[data-slot="message-bubble"]').hover();
    await firstResponse.getByRole("button", { name: "Reply", exact: true }).click();

    const chips = composer.locator('[data-slot="composer-mention"]');
    const caretPlacedAfterFocus = () =>
      window.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

    await expect(composer).toBeFocused();

    await caretPlacedAfterFocus();

    await expect(chips).toHaveCount(1);
    await expect(chips.first()).toContainText("Fixture streamed reply.");

    await composer.press("ControlOrMeta+a");
    await composer.press("Backspace");

    await expect(chips).toHaveCount(0);

    const more = async (message: typeof responses) => {
      await message.locator('[data-slot="message-bubble"]').hover();
      await message.getByRole("button", { name: "More actions", exact: true }).click();
    };

    const rewindItem = window.getByRole("menuitem", { name: /^Rewind to here/ });

    await more(responses.last());

    await expect(rewindItem).toHaveAttribute("aria-disabled", "true");

    await window.keyboard.press("Escape");

    await expect(rewindItem).toHaveCount(0);

    await more(prompts.last());
    await rewindItem.click();

    const confirm = window.getByRole("alertdialog", { name: "Rewind the conversation?" });

    await expect(confirm).toBeVisible();

    await desktop.screenshot(test.info().outputPath("rewind-confirm.png"));
    await confirm.getByRole("button", { name: "Rewind", exact: true }).click();

    await expect(confirm).toBeHidden();
    await expect(prompts).toHaveCount(1);
    await expect(responses).toHaveCount(1);
    await expect(composer).toHaveText("And the sugar?");
    await expect(composer).toBeFocused();

    const before = fixture.server.conversationRequests().length;

    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(responses).toHaveCount(2);
    await expect(complete).toBeVisible();

    // SAFETY: the resent prompt continues the agent session from the kept response, so the model sees the rewound prompt once, not twice.
    const sugar = fixture.server
      .conversationRequests()
      .slice(before)[0]
      ?.messages.filter(
        (message) => message.role === "user" && messageText(message).includes("And the sugar?"),
      );

    expect(sugar).toHaveLength(1);

    const caretAtEnd = () =>
      window.evaluate(() => {
        const selection = getSelection();
        const root = document.querySelector('[data-slot="composer-input"]');

        if (!selection?.focusNode || !root?.contains(selection.focusNode)) return false;
        const rest = document.createRange();
        rest.selectNodeContents(root);
        rest.setStart(selection.focusNode, selection.focusOffset);

        return rest.toString().trim() === "";
      });

    const replyTo = async (message: typeof responses) => {
      await message.locator('[data-slot="message-bubble"]').hover();
      await message
        .getByRole("toolbar", { name: "Message actions" })
        .getByRole("button", { name: "Reply", exact: true })
        .click();

      await expect.poll(caretAtEnd).toBe(true);
    };

    await replyTo(responses.first());

    await expect(chips).toHaveCount(1);

    await window.keyboard.type("which shelf? And ");
    await replyTo(prompts.first());

    await expect(chips).toHaveCount(2);

    await window.keyboard.type("why ask?");

    await expect(composer).toHaveText(
      /^Fixture streamed reply\..* which shelf\? And Where is the flour\?.* why ask\?$/,
    );

    await expect(composer).toBeFocused();

    await desktop.screenshot(test.info().outputPath("pending-reply.png"));

    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(responses).toHaveCount(3);
    await expect(chips).toHaveCount(0);

    const sentChips = prompts.last().locator('[data-slot="message-mention"]');

    await expect(sentChips).toHaveCount(2);
    await expect(sentChips.first()).toContainText("Fixture streamed reply.");
    await expect(sentChips.last()).toContainText("Where is the flour?");
    await expect(prompts.last()).toContainText("why ask?");

    const sentPrompts = () =>
      fixture.server.conversationRequests().map((request) => lastUserText(request));

    await expect
      .poll(sentPrompts)
      .toContainEqual(
        expect.stringContaining("replying to this excerpt of one of your earlier responses"),
      );

    await expect
      .poll(sentPrompts)
      .toContainEqual(
        expect.stringContaining("replying to this excerpt of one of their earlier prompts"),
      );

    await desktop.screenshot(test.info().outputPath("sent-reply.png"));
  });
});
