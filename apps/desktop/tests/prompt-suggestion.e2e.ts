import { expect, test } from "@playwright/test";

import { withModelDesktop } from "./model-fixture";
import { firstUserText, submit } from "./model-server";

test("The composer suggests the next prompt after a reply, Tab fills it in, and Settings turns it off", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    let suggestions = 0;

    fixture.server.generate("suggestion", () =>
      submit({ prompt: `Run the tests\n for step ${++suggestions}` }),
    );

    const { window } = await fixture.launch();

    const project = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Suggestions", sources: [] }),
    );

    if (project.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();

    await expect(window.getByRole("button", { name: /^Model: OpenCode/ })).toBeVisible();

    await window.getByLabel("Prompt", { exact: true }).fill("Fix the login form");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    const message = window.getByLabel("Message", { exact: true });

    await expect(message).toHaveAttribute("aria-placeholder", "Run the tests for step 1");
    await expect(message).toHaveText("");

    await desktop.screenshot(test.info().outputPath("prompt-suggestion.png"));

    const asked = fixture.server.requests.find((request) => request.kind === "suggestion")!;

    expect(firstUserText(asked)).toContain('{"role":"user","text":"Fix the login form"}');
    expect(firstUserText(asked)).toContain('{"role":"agent","text":"Fixture streamed reply."}');

    await message.press("Tab");

    await expect(message).toHaveText("Run the tests for step 1");
    await expect(message).toBeFocused();

    await message.press("Enter");

    await expect(
      window.getByRole("article", { name: "You message", exact: true }).last(),
    ).toContainText("Run the tests for step 1");

    await expect(message).toHaveAttribute("aria-placeholder", "Run the tests for step 2");

    await window.evaluate(() =>
      globalThis.window.chef.request({
        type: "set-thread-settings",
        settings: { suggestPrompts: false },
      }),
    );

    await expect(message).toHaveAttribute("aria-placeholder", "Write a message…");

    await message.fill("One more");
    await message.press("Enter");

    await expect(window.getByRole("article", { name: "Agent message", exact: true })).toHaveCount(
      3,
    );

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await expect(message).toHaveAttribute("aria-placeholder", "Write a message…");

    expect(suggestions).toBe(2);

    await window.evaluate(() => {
      location.hash = "/settings/behavior";
    });

    const toggle = window.getByRole("switch", { name: "Suggest next prompts", exact: true });

    await expect(toggle).not.toBeChecked();

    await toggle.click();

    await expect(toggle).toBeChecked();

    await desktop.screenshot(test.info().outputPath("prompt-suggestion-settings.png"));
  });
});
