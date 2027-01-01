import { expect, test } from "@playwright/test";

import { expectNoPaneScrollAbove } from "./desktop-fixture";
import { closeMissionSidebar } from "./mission-sidebar";
import { chooseModel, withModelDesktop } from "./model-fixture";
import { lastUserText } from "./model-server";

const recipe = Array.from(
  { length: 40 },
  (_, step) => `${step + 1}. Stir the sauce, taste it, then add a little more salt.`,
).join("\n");

test("at phone width, the chat fills its pane and scrolls from its padding", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      (request) =>
        request.kind === "conversation" && lastUserText(request).includes("Write the recipe"),
      () => ({ chunks: [recipe] }),
    );

    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await chooseModel(window);
    await window.getByLabel("Prompt", { exact: true }).fill("Write the recipe");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await closeMissionSidebar(window);
    await desktop.resize(780, 1400, 2);

    const pane = window.getByRole("region", { name: "Mission conversation" });
    const transcript = window.getByRole("region", { name: "Conversation transcript" });
    const messages = window.getByRole("log", { name: "Messages" });
    const top = () => transcript.evaluate((element) => element.scrollTop);

    await expect.poll(top).toBeGreaterThan(400);

    await desktop.screenshot(test.info().outputPath("narrow-chat.png"));

    const box = (await pane.boundingBox())!;

    expect.soft((await messages.boundingBox())!.width / box.width).toBeGreaterThan(0.85);

    await expectNoPaneScrollAbove(transcript, window.locator("html"));

    for (const x of [box.x + 4, box.x + box.width - 4]) {
      await window.mouse.move(x, box.y + 200);
      const before = await top();
      await window.mouse.wheel(0, -200);

      await expect.poll(top).toBeLessThan(before);
    }
  });
});
