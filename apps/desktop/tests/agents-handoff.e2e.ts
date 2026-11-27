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

test("an agent passes work on to another, which passes it on again; the exchange shows inside the asking agent's chain of thought as one flat thread, live while the agents answer", async () => {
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
        : { text: "Shelf shipped; Reviewer and Lead signed off." },
    );

    pi.server.script(speaking("Reviewer", "Review the new shelf."), (_request, step) =>
      step === 0
        ? {
            toolCall: {
              name: "ask_agent",
              arguments: { agent: "Lead", message: "Test the new shelf." },
            },
          }
        : { text: "Approved; Lead says it holds 20 kg." },
    );

    pi.server.script(speaking("Lead", "Test the new shelf."), () => ({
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

    const trace = window.getByRole("region", { name: "Dev activity", exact: true });
    const toggle = trace.getByRole("button").first();

    await expect(toggle).toContainText("Waiting for Reviewer");

    await expect(
      window.getByRole("region", { name: /^Conversation between/ }),
      "the exchange lives in the chain of thought, not in a fold of its own",
    ).toHaveCount(0);

    await toggle.click();

    const step = trace.getByRole("button", { name: /^Waiting for Reviewer/ });

    await expect(step).toHaveAttribute("aria-expanded", "true");

    const thread = trace.getByRole("log", {
      name: "Conversation between Dev and Reviewer",
      exact: true,
    });

    const authors = thread.locator('[data-slot="agent-trace-message-author"]');
    const contents = thread.locator('[data-slot="agent-trace-message-content"]');
    const metas = thread.locator('[data-slot="agent-trace-message"] > div:first-child');

    await expect(authors).toHaveText(["Dev", "Reviewer", "Lead", "Reviewer"]);
    await expect(metas.nth(0)).toContainText(/asked · \d/);
    await expect(metas.nth(1)).toContainText("asked Lead");
    await expect(metas.nth(2)).toContainText("is working…");
    await expect(metas.nth(3)).toContainText("is working…");

    await expect(contents).toHaveText([
      "Review the new shelf.",
      "Test the new shelf.",
      /Loaded the shelf/,
    ]);

    await desktop.screenshot(test.info().outputPath("handoff-working.png"));

    pi.server.release("tester");

    const reply = window.getByRole("article", { name: "Dev message", exact: true });

    await expect(reply).toContainText("Shelf shipped; Reviewer and Lead signed off.", {
      timeout: 30_000,
    });

    await expect(toggle).toHaveAccessibleName(/^Dev worked for /);
    await expect(toggle).toContainText("Reviewer");

    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();

    await expect(
      trace.getByRole("button", { name: /^Talked to Reviewer 2 messages · \d/ }),
      "the ask reads as the exchange itself, not as a generic step",
    ).toHaveCount(1);

    await expect(trace.getByText(/^(Asking|Asked) another agent$/)).toHaveCount(0);
    await expect(thread).toHaveCount(1);
    await expect(authors).toHaveText(["Dev", "Reviewer", "Lead", "Reviewer"]);
    await expect(metas.nth(2)).toContainText(/answered Reviewer · \d/);
    await expect(metas.nth(3)).toContainText(/^Reviewer\s*answered · \d/);

    await expect(contents).toHaveText([
      "Review the new shelf.",
      "Test the new shelf.",
      /Loaded the shelf: it holds 20 kg\./,
      /Approved; Lead says it holds 20 kg\./,
    ]);

    await expect(
      window.getByText("Approved; Lead says it holds 20 kg."),
      "the exchange shows once",
    ).toHaveCount(1);

    await desktop.screenshot(test.info().outputPath("handoff-open.png"));
    await trace.getByRole("button", { name: /^Talked to Reviewer/ }).scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("handoff-open-step.png"));

    expect(
      pi.server
        .conversationRequests()
        .every((request) => /You are (Dev|Reviewer|Lead), /.test(systemOf(request))),
      "Pi stays out of a message that mentions another agent",
    ).toBe(true);
  });
});
