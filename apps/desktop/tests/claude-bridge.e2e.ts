import { homedir } from "node:os";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { choosePi, withPiDesktop } from "./pi-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

test.skip(
  process.env.CHEF_E2E_CLAUDE !== "1",
  "Runs real turns on the signed-in claude CLI; set CHEF_E2E_CLAUDE=1 to run it.",
);

test("A conversation on the built-in Claude bridge answers through the user's claude and remembers the previous turn", async () => {
  test.setTimeout(240_000);
  await withPiDesktop(async (desktop, pi) => {
    const { window } = await pi.launch({ HOME: homedir() });

    await window.emulateMedia({ reducedMotion: "reduce" });

    const created = await request(window, { type: "create-project", name: "Bridge", sources: [] });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await choosePi(window, form, "Claude Haiku 4.5", "Claude Code");

    await form
      .getByLabel("Prompt", { exact: true })
      .fill("The code word is quince-4412. Reply with only the word: noted");

    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);

    const replies = window.getByRole("article", { name: "Chef message", exact: true });

    await expect(replies.first()).toContainText(/noted/i, { timeout: 90_000 });

    const chat = window.getByRole("form", { name: "Send message", exact: true });

    await chat
      .getByLabel("Message", { exact: true })
      .fill("What was the code word? Reply with the code word only.");

    await chat.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(replies.last()).toContainText("quince-4412", { timeout: 90_000 });

    await desktop.screenshot(test.info().outputPath("claude-bridge-thread.png"));
  });
});
