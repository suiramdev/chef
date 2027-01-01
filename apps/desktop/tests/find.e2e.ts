import { expect, test, type Page } from "@playwright/test";

import { chooseModel, withModelDesktop } from "./model-fixture";
import { lastUserText } from "./model-server";

const highlighted = (window: Page, name: "find-match" | "find-current") =>
  window.evaluate(
    (key) => Array.from(CSS.highlights.get(key) ?? [], (range) => range.toString()),
    name,
  );

const currentMatchInView = (window: Page) =>
  window.evaluate(() => {
    const [range] = CSS.highlights.get("find-current") ?? [];
    const box = document
      .querySelector('[aria-label="Conversation transcript"]')!
      .getBoundingClientRect();

    if (!(range instanceof Range)) return false;
    const rect = range.getBoundingClientRect();

    return rect.height > 0 && rect.top >= box.top && rect.bottom <= box.bottom;
  });

const filler = Array.from({ length: 60 }, (_, line) => `Shelf ${line + 1} holds dry goods.`);

test("Ctrl+F finds text in the conversation, or in the composer when a draft is being written", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      (request) =>
        request.kind === "conversation" && lastUserText(request).includes("fixture:find"),
      () => ({
        chunks: [
          ["The **saffron** jar is first.", ...filler, "The Saffron tin is last."].join("\n\n"),
        ],
      }),
    );

    const { window } = await fixture.launch();

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await chooseModel(window);
    await window.getByRole("combobox", { name: "Prompt", exact: true }).click();
    await window.keyboard.type("list the pantry fixture:find");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    const transcript = window.getByRole("region", { name: "Conversation transcript" });
    const message = window.getByRole("combobox", { name: "Message", exact: true });

    await expect(transcript.getByText("The Saffron tin is last.")).toBeVisible({ timeout: 30_000 });
    await expect(window.getByRole("button", { name: "Stop agent" })).toHaveCount(0);

    await message.click();
    await window.keyboard.press("Control+f");

    const conversation = window.getByRole("search", { name: "Find in conversation" });
    const field = conversation.getByRole("textbox");

    await expect(field).toBeFocused();

    await window.keyboard.type("saffron");

    await expect(conversation.getByRole("status")).toHaveText("2 of 2");
    expect(await highlighted(window, "find-current")).toEqual(["Saffron"]);

    await expect(window.getByRole("button", { name: "Jump to latest" })).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("find-conversation.png"));

    await window.keyboard.press("Enter");

    await expect(conversation.getByRole("status")).toHaveText("1 of 2");
    await expect.poll(() => currentMatchInView(window)).toBe(true);
    await expect(window.getByRole("button", { name: "Jump to latest" })).toBeVisible();

    await window.keyboard.press("Shift+Enter");

    await expect(conversation.getByRole("status")).toHaveText("2 of 2");
    await expect.poll(() => currentMatchInView(window)).toBe(true);

    await field.fill("the saffron jar");

    await expect(conversation.getByRole("status")).toHaveText("1 of 1");
    expect(await highlighted(window, "find-current")).toEqual(["The saffron jar"]);

    await field.fill("cardamom");

    await expect(conversation.getByRole("status")).toHaveText("No results");

    await window.keyboard.press("Escape");

    await expect(conversation).toHaveCount(0);
    await expect(message).toBeFocused();
    expect(await highlighted(window, "find-current")).toEqual([]);

    await window.keyboard.type("rice then beans then rice");
    await window.keyboard.press("Control+f");

    const draft = window.getByRole("search", { name: "Find in message" });

    await expect(draft.getByRole("textbox")).toBeFocused();
    await expect(conversation).toHaveCount(0);

    await window.keyboard.type("rice");

    await expect(draft.getByRole("status")).toHaveText("1 of 2");

    await window.keyboard.press("Enter");

    await expect(draft.getByRole("status")).toHaveText("2 of 2");

    await desktop.screenshot(test.info().outputPath("find-composer.png"));

    await window.keyboard.press("Escape");

    await expect(draft).toHaveCount(0);
    await expect(message).toBeFocused();

    await window.keyboard.type("lentils");

    await expect(message).toHaveText("rice then beans then lentils");

    await transcript.click({ position: { x: 5, y: 5 } });
    await window.keyboard.press("Control+f");

    await expect(conversation.getByRole("textbox")).toBeFocused();
    await expect(draft).toHaveCount(0);
  });
});
