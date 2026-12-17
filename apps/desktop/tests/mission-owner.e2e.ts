import { expect, test } from "@playwright/test";

import { choosePi, withPiDesktop } from "./pi-fixture";
import { lastUserText, messageText, type PiModelRequest } from "./pi-model-server";

const systemOf = (request: PiModelRequest) =>
  request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");

test("the New mission composer picks the mission's owner, preset to No agent; the owner answers every message, the mission composer shows it without a picker, and its chain of thought sits evenly between the prompt and the reply", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script(
      (request) =>
        request.kind === "conversation" &&
        systemOf(request).includes("You are Reviewer, ") &&
        lastUserText(request).includes("fixture:mission-owner"),
      () => ({ reasoning: "Counting the jars on each shelf.", text: "Larder stocked." }),
    );

    pi.server.script(
      (request) =>
        request.kind === "conversation" &&
        systemOf(request).includes("You are Reviewer, ") &&
        lastUserText(request).includes("And the cellar?"),
      () => ({ text: "The cellar is dry." }),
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
    const owner = composer.getByRole("button", { name: /^Agent: / });
    const choices = window.getByRole("menuitemradio");
    const pick = async (name: string) => {
      await owner.click();
      await window.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }).click();

      await expect(owner).toHaveAccessibleName(`Agent: ${name}`);
    };

    await expect(owner).toHaveAccessibleName("Agent: No agent");

    await owner.click();

    await expect(choices.filter({ hasText: /^Chef/ })).toHaveCount(0);
    await expect(choices.filter({ hasText: /^No agent/ })).toHaveAttribute("aria-checked", "true");

    await window.keyboard.press("Escape");

    await pick("Dev");
    await pick("Reviewer");

    await owner.click();

    await expect(window.getByRole("menuitemcheckbox")).toHaveCount(0);
    await expect(choices.filter({ hasText: /^Reviewer/ })).toHaveAttribute("aria-checked", "true");
    await expect(window.locator('[role="menuitemradio"][aria-checked="true"]')).toHaveCount(1);

    await window.waitForFunction(() =>
      document.getAnimations().every((animation) => animation.playState !== "running"),
    );

    await desktop.screenshot(test.info().outputPath("new-mission-owner.png"));
    await window.keyboard.press("Escape");

    await expect(choices).toHaveCount(0);

    await window.getByRole("combobox", { name: "Prompt", exact: true }).click();
    await window.keyboard.type("stock the larder fixture:mission-owner");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    const reply = window.getByRole("article", { name: "Reviewer message", exact: true });

    await expect(reply).toContainText("Larder stocked.", { timeout: 30_000 });
    await expect(reply.locator('[data-slot="message-author"]')).toHaveText("Reviewer");

    const shown = window.getByRole("link", { name: "Agent: Reviewer", exact: true });
    const message = window.getByRole("combobox", { name: "Message", exact: true });

    await expect(shown).toBeVisible();
    await expect(window.getByRole("button", { name: /^Agent: / })).toHaveCount(0);
    await expect(message).toHaveAttribute("aria-placeholder", /^Message Reviewer…/);

    const trace = window.getByRole("region", { name: "Reviewer activity", exact: true });
    const prompt = window
      .getByRole("article", { name: "You message", exact: true })
      .locator('[data-slot="message-content"]');

    await expect(trace).toBeVisible();
    await expect(window.getByRole("separator", { name: /^Now talking with / })).toHaveCount(0);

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

    await message.click();
    await window.keyboard.type("And the cellar?");
    await window.keyboard.press("Enter");

    await expect(
      window.getByRole("article", { name: "Reviewer message", exact: true }).last(),
    ).toContainText("The cellar is dry.", { timeout: 30_000 });

    await expect(window.getByRole("article", { name: "Pi message", exact: true })).toHaveCount(0);

    expect(
      pi.server
        .conversationRequests()
        .every(
          (request) =>
            systemOf(request).includes("You are Reviewer, ") &&
            systemOf(request).includes("the agent who owns this Chef mission"),
        ),
      "the owner answers every message in its mission",
    ).toBe(true);

    await desktop.screenshot(test.info().outputPath("mission-owner-thread.png"));
  });
});
