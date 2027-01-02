import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { chooseModel, fixtureModel, withModelDesktop } from "./model-fixture";
import { lastUserText, submit } from "./model-server";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

test("Auto effort: the classifier model picks a level per message in a thread", async () => {
  test.setTimeout(240_000);

  await withModelDesktop(
    async (desktop, fixture) => {
      fixture.server.generate("judgement", (sent) =>
        submit({ choice: lastUserText(sent).includes("typo") ? "low" : "high" }),
      );

      const { window } = await fixture.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });

      const created = await request(window, {
        type: "create-project",
        name: "Auto effort",
        sources: [],
      });

      if (created.type !== "project-created") throw new Error("Expected a real Project");

      await window.getByRole("link", { name: "New mission", exact: true }).click();

      const form = window.getByRole("form", { name: "New mission", exact: true });

      await chooseModel(window, form);

      const model = form.getByRole("button", { name: /^Model: / });

      await model.click();

      const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
      const auto = window.getByRole("menuitemradio", { name: "Auto", exact: true });

      await picker.getByRole("button", { name: /^Effort/ }).click();

      await expect(auto).toBeVisible();

      const shotDir = process.env.AUTO_EFFORT_SHOT_DIR;
      const shot = (name: string) =>
        desktop.screenshot(shotDir ? `${shotDir}/${name}` : test.info().outputPath(name));

      await shot("01-effort-menu-auto.png");
      await auto.click();
      await window.keyboard.press("Escape");

      await expect(picker).toHaveCount(0);
      await expect(model).toHaveAccessibleDescription("Auto");

      const refactor =
        "Refactor the authentication layer to support OAuth device flow across the daemon, protocol and desktop, keeping backward compatibility and migrations.";

      await form.getByLabel("Prompt", { exact: true }).fill(refactor);
      await shot("02-composer-auto.png");
      await form.getByRole("button", { name: "Start mission", exact: true }).click();

      await expect(window).toHaveURL(/#\/missions\//);
      await expect(window.getByText(/Fixture (streamed|resumed) reply\./)).toBeVisible({
        timeout: 120_000,
      });

      await shot("03-thread-first-reply.png");

      const chat = window.getByRole("form", { name: "Send message", exact: true });

      await chat.getByLabel("Message", { exact: true }).fill("Fix the typo in the README title.");
      await chat.getByRole("button", { name: "Send message", exact: true }).click();

      await expect(window.getByText(/Fixture (streamed|resumed) reply\./)).toHaveCount(2, {
        timeout: 120_000,
      });

      await shot("04-thread-second-reply.png");

      expect(fixture.server.conversationRequests().map((sent) => sent.reasoningEffort)).toEqual([
        "high",
        "low",
      ]);
    },
    { models: [fixtureModel, { id: "fixture-haiku", name: "Fixture Haiku" }] },
  );
});
