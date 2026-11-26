import { expect, test } from "@playwright/test";

import { choosePi, withPiDesktop } from "./pi-fixture";
import { lastUserText, messageText, type PiModelRequest } from "./pi-model-server";

const systemOf = (request: PiModelRequest) =>
  request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");

const speaking = (name: string, asked: string) => (request: PiModelRequest) =>
  request.kind === "conversation" &&
  systemOf(request).includes(`You are ${name}, `) &&
  lastUserText(request).includes(asked);

test("an agent passes work on to another, which passes it on again; the chain folds into one status line that names who is talking to whom, and each conversation opens on demand as chat bubbles inside the one it came from", async () => {
  test.setTimeout(150_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script(speaking("Dev", "fixture:handoff"), (_request, step) =>
      step === 0
        ? {
            toolCall: {
              name: "ask_agent",
              arguments: { agent: "Reviewer", message: "Review the new shelf." },
            },
          }
        : { text: "Shelf shipped; Reviewer and Tester signed off." },
    );

    pi.server.script(speaking("Reviewer", "Review the new shelf."), (_request, step) =>
      step === 0
        ? {
            toolCall: {
              name: "ask_agent",
              arguments: { agent: "Tester", message: "Test the new shelf." },
            },
          }
        : { text: "Approved; Tester says it holds 20 kg." },
    );

    pi.server.script(speaking("Tester", "Test the new shelf."), () => ({
      chunks: ["Loaded the shelf", { hold: "tester" }, ": it holds 20 kg."],
    }));

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });

    const created = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Shelf", sources: [] }),
    );

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await choosePi(window);

    await window.getByLabel("Prompt", { exact: true }).click();
    await window.keyboard.type("@Dev");
    await window
      .getByRole("listbox", { name: "Context suggestions", exact: true })
      .getByRole("option", { name: /^Dev/ })
      .click();

    await window.keyboard.type("build a shelf and get it checked fixture:handoff");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    await pi.server.waiting("tester");

    const discussion = window.getByRole("region", {
      name: "Conversation between Dev and Reviewer",
      exact: true,
    });

    await expect(discussion).toHaveCount(1);
    await expect(discussion.getByRole("status")).toHaveText(
      "Dev is talking to Reviewer · Reviewer is talking to Tester",
    );

    await expect(discussion.getByRole("button")).toHaveAttribute("aria-expanded", "false");

    await desktop.screenshot(test.info().outputPath("handoff-working.png"));

    pi.server.release("tester");

    const reply = window.getByRole("article", { name: "Dev message", exact: true });

    await expect(reply).toContainText("Shelf shipped; Reviewer and Tester signed off.", {
      timeout: 30_000,
    });

    const toggle = discussion.getByRole("button", {
      name: "Dev talked to Reviewer",
      exact: true,
    });

    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(window.getByText("Approved; Tester says it holds 20 kg.")).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("handoff-folded.png"));

    await toggle.click();

    const nested = discussion.getByRole("region", {
      name: "Conversation between Reviewer and Tester",
      exact: true,
    });

    const nestedToggle = nested.getByRole("button", {
      name: "Reviewer talked to Tester",
      exact: true,
    });

    await expect(
      discussion
        .getByRole("article", { name: "Dev message", exact: true })
        .locator('[data-slot="message-content"]'),
    ).toHaveText("Review the new shelf.");

    await expect(
      discussion
        .getByRole("article", { name: "Reviewer message", exact: true })
        .locator('[data-slot="message-content"]'),
    ).toContainText("Approved; Tester says it holds 20 kg.");

    await expect(nestedToggle).toHaveAttribute("aria-expanded", "false");
    await expect(discussion.getByText("Loaded the shelf: it holds 20 kg.")).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("handoff-open.png"));

    await nestedToggle.focus();
    await window.keyboard.press("Enter");

    await expect(nestedToggle).toHaveAttribute("aria-expanded", "true");
    await expect(
      nested
        .getByRole("article", { name: "Reviewer message", exact: true })
        .locator('[data-slot="message-content"]'),
    ).toHaveText("Test the new shelf.");

    await expect(
      nested
        .getByRole("article", { name: "Tester message", exact: true })
        .locator('[data-slot="message-content"]'),
    ).toContainText("Loaded the shelf: it holds 20 kg.");

    await desktop.screenshot(test.info().outputPath("handoff-nested-open.png"));

    expect(
      pi.server
        .conversationRequests()
        .every((request) => /You are (Dev|Reviewer|Tester), /.test(systemOf(request))),
      "Pi stays out of a message that mentions another agent",
    ).toBe(true);
  });
});
