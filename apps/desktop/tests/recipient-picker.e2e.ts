import { expect, test } from "@playwright/test";

import { choosePi, withPiDesktop } from "./pi-fixture";
import { lastUserText, messageText, type PiModelRequest } from "./pi-model-server";

const systemOf = (request: PiModelRequest) =>
  request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");

test("the New mission composer picks exactly one agent to talk to, that agent answers the first prompt, and its chain of thought sits evenly between the prompt and the reply", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script(
      (request) =>
        request.kind === "conversation" &&
        systemOf(request).includes("You are Reviewer, ") &&
        lastUserText(request).includes("fixture:recipient-picker"),
      () => ({ reasoning: "Counting the jars on each shelf.", text: "Larder stocked." }),
    );

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });

    const created = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Larder", sources: [] }),
    );

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await choosePi(window);

    const composer = window.getByRole("form", { name: "New mission", exact: true });
    const recipient = composer.getByRole("button", { name: /^Message to / });
    const choices = window.getByRole("menuitemradio");
    const pick = async (name: string) => {
      await recipient.click();
      await window.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }).click();

      await expect(recipient).toHaveAccessibleName(`Message to ${name}`);
    };

    await expect(recipient).toHaveAccessibleName("Message to Pi");

    await pick("Dev");
    await pick("Reviewer");

    await recipient.click();

    await expect(window.getByRole("menuitemcheckbox")).toHaveCount(0);
    await expect(choices.filter({ hasText: /^Reviewer/ })).toHaveAttribute("aria-checked", "true");
    await expect(window.locator('[role="menuitemradio"][aria-checked="true"]')).toHaveCount(1);

    await desktop.screenshot(test.info().outputPath("new-mission-recipient.png"));
    await window.keyboard.press("Escape");

    await expect(choices).toHaveCount(0);

    await window.getByRole("combobox", { name: "Prompt", exact: true }).click();
    await window.keyboard.type("stock the larder fixture:recipient-picker");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    const reply = window.getByRole("article", { name: "Reviewer message", exact: true });

    await expect(reply).toContainText("Larder stocked.", { timeout: 30_000 });
    await expect(
      window
        .getByRole("article", { name: "You message", exact: true })
        .locator('[data-slot="message-recipients"]'),
    ).toContainText("Reviewer");

    await expect(window.getByRole("button", { name: /^Message to / })).toHaveAccessibleName(
      "Message to Reviewer",
    );

    expect(
      pi.server
        .conversationRequests()
        .every((request) => systemOf(request).includes("You are Reviewer, ")),
      "only the picked agent answers the first prompt",
    ).toBe(true);

    const trace = window.getByRole("region", { name: "Reviewer activity", exact: true });
    const prompt = window
      .getByRole("article", { name: "You message", exact: true })
      .locator('[data-slot="message-content"]');

    await expect(trace).toBeVisible();

    const [above, traced, below] = await Promise.all([
      prompt.boundingBox(),
      trace.boundingBox(),
      reply.boundingBox(),
    ]);

    if (!above || !traced || !below)
      throw new Error("Expected the prompt, trace and reply laid out");

    const before = traced.y - (above.y + above.height);
    const after = below.y - (traced.y + traced.height);

    expect(
      Math.abs(before - after),
      `trace spacing: ${before}px above, ${after}px below`,
    ).toBeLessThanOrEqual(1);

    expect(after).toBeLessThanOrEqual(28);

    await desktop.screenshot(test.info().outputPath("recipient-thread-trace.png"));
  });
});
