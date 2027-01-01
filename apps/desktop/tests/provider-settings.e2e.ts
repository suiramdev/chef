import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import { lastUserText, startModelServer } from "./model-server";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

const secret = "sk-local-e2e";

test("A coding agent is found, given an API key, used and signed out entirely from Chef Settings", async () => {
  test.setTimeout(180_000);
  const server = await startModelServer({ requireApiKey: secret });

  await withDesktop(async (desktop) => {
    server.enqueue({ text: "OpenCode answered through Chef." });
    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(() => {
      location.hash = "/settings/models";
    });

    await expect(window.getByRole("heading", { level: 1, name: "Models" })).toBeVisible();
    await expect(window.getByText("Install a coding agent", { exact: true })).toBeVisible({
      timeout: 20_000,
    });

    await desktop.screenshot(test.info().outputPath("no-agents.png"));

    await server.installAgent(desktop.dataDirectory, [{ id: "lab-model", name: "Lab Model" }]);
    await window.getByRole("button", { name: "Check again", exact: true }).click();

    const agent = window.getByRole("region", { name: "OpenCode", exact: true });
    const own = agent.getByText(/^Uses the sign-in you set up in OpenCode\./);

    await expect(own).toBeVisible({ timeout: 20_000 });

    await desktop.screenshot(test.info().outputPath("no-accounts.png"));

    const add = window.getByRole("button", { name: "Add account", exact: true });
    const dialog = window.getByRole("dialog");
    const provider = dialog.getByRole("radio", { name: "OpenRouter", exact: true });
    const key = dialog.getByLabel("Paste your OpenRouter API key", { exact: true });

    await add.click();
    await dialog.getByRole("combobox", { name: "Agent", exact: true }).fill("OpenCode");
    await window.getByRole("option", { name: "OpenCode", exact: true }).click();

    await expect(dialog.getByRole("radio")).toHaveCount(0);

    await dialog.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(provider).toBeVisible({ timeout: 20_000 });

    await dialog.getByRole("button", { name: "Cancel sign-in", exact: true }).click();

    await expect(provider).toHaveCount(0, { timeout: 20_000 });

    await dialog.getByLabel("Name", { exact: true }).fill("Bench");
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();

    await provider.click();
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(key).toBeVisible({ timeout: 20_000 });
    await expect(key).toHaveAttribute("type", "password");
    await expect(key).toHaveAttribute("autocomplete", "off");

    await key.fill(secret);
    await desktop.screenshot(test.info().outputPath("api-key-prompt.png"));
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(dialog).toHaveCount(0, { timeout: 20_000 });

    const bench = agent.getByRole("listitem", { name: "Bench", exact: true });

    await expect(bench).toContainText("API key");

    await expect(window.locator("body")).not.toContainText(secret, {
      useInnerText: true,
    });

    expect(
      await window.evaluate(
        (value) =>
          Array.from(document.querySelectorAll("input, textarea")).some(
            (field) =>
              (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
              field.value.includes(value),
          ),
        secret,
      ),
    ).toBe(false);

    await desktop.screenshot(test.info().outputPath("provider-configured.png"));

    const created = await request(window, {
      type: "create-project",
      name: "Pantry",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.evaluate(() => {
      location.hash = "/";
    });

    await window.getByRole("link", { name: "New mission", exact: true }).first().click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await form.getByRole("button", { name: /^Model: / }).click();
    const picker = window.getByRole("dialog", {
      name: "Choose model",
      exact: true,
    });

    await picker.getByRole("option", { name: /^Lab Model/ }).click();

    await expect(form.getByRole("button", { name: /^Model: / })).toContainText("Lab Model");

    await form.getByLabel("Prompt", { exact: true }).fill("Answer from the local lab");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);
    await expect(window.getByRole("article", { name: "Agent message", exact: true })).toContainText(
      "OpenCode answered through Chef.",
      { timeout: 20_000 },
    );

    const turns = server
      .conversationRequests()
      .filter((sent) => lastUserText(sent).includes("Answer from the local lab"));

    expect(turns.map((sent) => [sent.model, sent.authorization, sent.status])).toEqual([
      ["lab-model", `Bearer ${secret}`, 200],
    ]);

    await desktop.screenshot(test.info().outputPath("provider-thread.png"));

    await window.evaluate(() => {
      location.hash = "/settings/models";
    });

    await bench.getByRole("button", { name: "More actions for Bench", exact: true }).click();
    await window.getByRole("menuitem", { name: "Remove account", exact: true }).click();
    await window
      .getByRole("alertdialog")
      .getByRole("button", { name: "Remove account", exact: true })
      .click();

    await expect(own).toBeVisible({ timeout: 20_000 });
  }).finally(() => server.close());
});
