import { expect, test, type Page } from "@playwright/test";

import { chooseEffort, fixtureModel, withModelDesktop } from "./model-fixture";
import { lastUserText, submit } from "./model-server";
import { openAgentWork, unfoldThinking } from "./thinking";

const changes = (window: Page) =>
  window.evaluate(async () => {
    const missionId = /#\/missions\/([^/?]+)/.exec(location.hash)?.[1] ?? "";
    const reply = await globalThis.window.chef.request({ type: "thread", missionId });

    return reply.type === "thread-state"
      ? reply.events.flatMap((event) =>
          event.type === "effort-changed" ? [`${event.reason}: ${event.effort}`] : [],
        )
      : [];
  });

test("Auto effort changes mid-turn on a steer and on a tool-failure streak, shown in the agent activity", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(
    async (desktop, fixture) => {
      fixture.server.generate("judgement", (sent) => {
        const state = lastUserText(sent);

        return submit({
          choice: /"consecutiveFailures":[1-9]/.test(state)
            ? "medium"
            : state.includes("a race")
              ? "high"
              : "low",
        });
      });

      const working = fixture.server.script("fixture:list", () => ({
        chunks: ["Listing. ", { hold: "steer" }],
      }));

      const steered = fixture.server.script("a race", (_sent, step) =>
        step < 3
          ? { toolCall: { name: "read", arguments: { path: `missing-${step}.txt` } } }
          : { chunks: [{ hold: "failed" }, "Nothing to read."] },
      );

      const { window } = await fixture.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });
      await window.getByRole("link", { name: "New mission", exact: true }).click();

      const form = window.getByRole("form", { name: "New mission", exact: true });

      await chooseEffort(window, form, "Auto");
      await form.getByLabel("Prompt", { exact: true }).fill("fixture:list the shelves");
      await form.getByRole("button", { name: "Start mission", exact: true }).click();
      await fixture.server.waiting("steer");

      expect(working.requests.map((sent) => sent.reasoningEffort)).toEqual(["low"]);

      const message = window.getByLabel("Message", { exact: true });

      await message.fill("Find out whether a race empties them");
      await message.press("Enter");

      await expect.poll(() => changes(window)).toEqual(["initial: low", "steer: high"]);

      fixture.server.release("steer");
      await fixture.server.waiting("failed");

      expect(steered.requests[0]?.reasoningEffort).toBe("high");

      await expect
        .poll(() => changes(window))
        .toEqual(["initial: low", "steer: high", "tool-failures: medium"]);

      fixture.server.release("failed");

      await expect(window.getByText("Nothing to read.")).toBeVisible();

      const work = await openAgentWork(window);

      for (const trace of await work.locator('[data-slot="run-trace"]').all())
        await unfoldThinking(trace);

      await expect(work.getByText(/^Changed effort/).first()).toBeVisible();

      await desktop.screenshot(test.info().outputPath("auto-effort-midturn.png"));
    },
    { models: [fixtureModel, { id: "fixture-haiku", name: "Fixture Haiku" }] },
  );
});
