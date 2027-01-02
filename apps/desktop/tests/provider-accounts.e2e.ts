import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { setApprovalMode, withDesktop } from "./desktop-fixture";
import { lastUserText, messageText, startModelServer } from "./model-server";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

test("Chef runs the user's own agent and answers a Mission in auto", async () => {
  test.setTimeout(120_000);
  const server = await startModelServer();

  await withDesktop(async (desktop) => {
    await server.installAgent(desktop.dataDirectory, [{ id: "tiny", name: "Tiny Local" }]);

    server.enqueue(
      {
        toolCall: {
          name: "bash",
          arguments: { command: "echo auto-mode-marker" },
        },
      },
      { reasoning: "Greeting the user.", text: "Hi from Chef." },
    );

    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(() => {
      location.hash = "/settings/models";
    });

    await expect(window.getByRole("heading", { level: 1, name: "Models" })).toBeVisible();

    const section = window.getByRole("region", {
      name: "Accounts",
      exact: true,
    });

    await expect(section.getByRole("heading", { name: "OpenCode", exact: true })).toBeVisible({
      timeout: 20_000,
    });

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

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await form.getByRole("button", { name: /^Model: / }).click();
    const picker = window.getByRole("dialog", {
      name: "Choose model",
      exact: true,
    });

    await picker.getByRole("option", { name: /^Tiny Local/ }).click();

    await expect(form.getByRole("button", { name: /^Model: OpenCode/ })).toBeVisible();

    await setApprovalMode(window, "auto");
    await form.getByLabel("Prompt", { exact: true }).fill("Say hello from Chef");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);
    await expect(
      window.getByRole("article", { name: "Agent message", exact: true }).last(),
    ).toContainText("Hi from Chef.", { timeout: 30_000 });

    const turns = server
      .conversationRequests()
      .filter((sent) => lastUserText(sent).includes("Say hello from Chef"));

    expect(turns.map((sent) => sent.model)).toEqual(["tiny", "tiny"]);

    expect(turns[0]?.tools).toContain("bash");
    expect(messageText(turns[1]?.messages.at(-1))).toContain("auto-mode-marker");
    expect(turns[1]?.messages.at(-1)?.role).toBe("tool");

    await desktop.screenshot(test.info().outputPath("provider-mission.png"));
  }).finally(() => server.close());
});
