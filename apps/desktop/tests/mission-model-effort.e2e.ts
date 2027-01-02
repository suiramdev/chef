import { expect, test } from "@playwright/test";

import { missionTitle } from "./mission-sidebar";
import { chooseModel, fixtureModel, withModelDesktop } from "./model-fixture";
import { firstUserText, messageText, type ModelTurn, submit } from "./model-server";

const quick = { id: "fixture-haiku", name: "Fixture Haiku", reasoning: true };

test("a mission an agent starts with create_mission on another model and effort runs on them, and each mission header shows the model and effort it runs with", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(
    async (desktop, fixture) => {
      const parentPrompt = "fixture:pick-a-model";
      const childPrompt = "fixture:quick-chore";

      fixture.server.generate("title", (sent) =>
        firstUserText(sent).includes(childPrompt)
          ? submit({ title: "Quick chore", type: "chore", branch: "quick-chore" })
          : submit({ title: "Pick a model", type: "feat", branch: "pick-a-model" }),
      );

      const parent = fixture.server.script(parentPrompt, (_sent, step): ModelTurn =>
        step === 0
          ? {
              toolCall: {
                name: "create_mission",
                arguments: { prompt: childPrompt, model: "opencode/fixture-missing" },
              },
            }
          : step === 1
            ? {
                toolCall: {
                  name: "create_mission",
                  arguments: {
                    prompt: childPrompt,
                    subMission: true,
                    model: `opencode/${quick.id}`,
                    effort: "high",
                  },
                },
              }
            : { text: "Started the quick chore." },
      );

      const child = fixture.server.script(childPrompt, () => ({ text: "Chore done." }));

      const { window } = await fixture.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });
      const created = await window.evaluate(() =>
        globalThis.window.chef.request({ type: "create-project", name: "Chores", sources: [] }),
      );

      if (created.type !== "project-created") throw new Error("Expected a real Project");

      await window.getByRole("link", { name: "New mission", exact: true }).click();
      const form = window.getByRole("form", { name: "New mission", exact: true });

      await chooseModel(window, form);
      await form.getByLabel("Prompt", { exact: true }).fill(parentPrompt);
      await form.getByRole("button", { name: "Start mission", exact: true }).click();

      await expect(
        window.getByRole("article", { name: "Agent message", exact: true }).last(),
      ).toContainText("Started the quick chore.", { timeout: 20_000 });

      const details = window.getByRole("region", { name: "Mission details", exact: true });

      await missionTitle(window).click();

      await expect(details).toContainText(`${fixtureModel.name}· Default`);

      await window.keyboard.press("Escape");

      const refusal = parent.requests[1]?.messages
        .filter((message) => message.role === "tool")
        .map(messageText)
        .join("\n");

      expect(refusal).toMatch(/opencode\/fixture-missing isn't available/);
      expect(refusal).toContain(`opencode/${quick.id}`);

      const sidebar = window.getByRole("navigation", { name: "Main", exact: true });

      await sidebar
        .getByRole("list", { name: "Missions started by Pick a model", exact: true })
        .getByRole("link", { name: /^Quick chore/ })
        .click();

      await expect(window.getByRole("heading", { name: "Quick chore", exact: true })).toBeVisible();
      await expect(
        window.getByRole("article", { name: "Agent message", exact: true }).last(),
      ).toContainText("Chore done.", { timeout: 20_000 });

      await missionTitle(window).click();

      await expect(details).toContainText(`${quick.name}· High`);

      expect(child.requests.map((sent) => [sent.model, sent.reasoningEffort])).toEqual([
        [quick.id, "high"],
      ]);

      await window.waitForFunction(() =>
        document
          .getAnimations()
          .every(
            (animation) =>
              !(animation.timeline instanceof DocumentTimeline) ||
              animation.playState !== "running",
          ),
      );

      await desktop.screenshot(test.info().outputPath("mission-header-model-effort.png"));
    },
    { models: [fixtureModel, quick] },
  );
});
