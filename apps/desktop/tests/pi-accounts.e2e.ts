import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import { lastUserText, messageText, startPiModelServer } from "./pi-model-server";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

test("Pi runs on its own providers and answers a Thread in auto", async () => {
  test.setTimeout(120_000);
  const server = await startPiModelServer();

  await withDesktop(async (desktop) => {
    await server.writeModelsJson(desktop.dataDirectory, {
      provider: "local",
      name: "Local Lab",
      apiKey: "sk-local-models-json",
      models: [{ id: "tiny", name: "Tiny Local" }],
    });

    server.enqueue(
      {
        toolCall: {
          name: "bash",
          arguments: { command: "echo pi-auto-marker" },
        },
      },
      { reasoning: "Greeting the user.", text: "Hi from Pi." },
    );

    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await expect(window.getByRole("heading", { level: 1, name: "Provider" })).toBeVisible();
    await expect(window.getByText(/Pi v/)).toBeVisible({ timeout: 20_000 });

    const section = window.getByRole("region", {
      name: "Model providers",
      exact: true,
    });

    await expect(
      section.getByRole("heading", { name: "Model providers", exact: true }),
    ).toBeVisible();

    await expect(section).not.toContainText(/terminal|\/login/i);

    const created = await request(window, {
      type: "create-project",
      name: "Pantry",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.evaluate(() => {
      location.hash = "/";
    });

    await window.getByRole("link", { name: "New thread", exact: true }).click();
    const form = window.getByRole("form", { name: "New thread", exact: true });

    await form.getByRole("button", { name: /^Model: / }).click();
    const picker = window.getByRole("dialog", {
      name: "Choose model",
      exact: true,
    });

    await picker.getByRole("button", { name: /^Local Lab/ }).click();
    await picker.getByRole("option", { name: /^Tiny Local/ }).click();

    await expect(form.getByRole("button", { name: /^Model: Local Lab/ })).toBeVisible();

    await form.getByRole("button", { name: /^Approval mode: / }).click();
    await window.getByRole("menuitemradio", { name: "Auto-approve actions", exact: true }).click();

    await expect(
      form.getByRole("button", { name: "Approval mode: Auto", exact: true }),
    ).toBeVisible();

    await form.getByLabel("Prompt", { exact: true }).fill("Say hello from Pi");
    await form.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window).toHaveURL(/#\/threads\//);
    await expect(
      window.getByRole("article", { name: "Pi message", exact: true }).last(),
    ).toContainText("Hi from Pi.", { timeout: 30_000 });

    const turns = server
      .conversationRequests()
      .filter((sent) => lastUserText(sent).includes("Say hello from Pi"));

    expect(turns.map((sent) => [sent.model, sent.authorization])).toEqual([
      ["tiny", "Bearer sk-local-models-json"],
      ["tiny", "Bearer sk-local-models-json"],
    ]);

    expect(turns[0]?.tools).toContain("bash");
    expect(messageText(turns[1]?.messages.at(-1))).toContain("pi-auto-marker");
    expect(turns[1]?.messages.at(-1)?.role).toBe("tool");

    await desktop.screenshot(test.info().outputPath("pi-thread.png"));
  }).finally(() => server.close());
});
