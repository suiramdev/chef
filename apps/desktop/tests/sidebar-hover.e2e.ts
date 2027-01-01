import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withModelDesktop } from "./model-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

test("The sidebar highlights the mission under the pointer after a new mission gets its title and moves in the list", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (_desktop, fixture) => {
    const { window, account } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });

    const project = await request(window, { type: "create-project", name: "Kitchen", sources: [] });

    if (project.type !== "project-created") throw new Error("Expected a Project");

    const start = async (prompt: string) => {
      const reply = await request(window, {
        type: "start-mission",
        projectId: project.projectId,
        prompt,
        agentAccountId: account.id,
        model: fixture.model,
        effort: null,
        mode: "checkout",
        approvalMode: "auto",
        context: { mentions: [], attachmentIds: [] },
      });

      if (reply.type !== "mission-started") throw new Error(`Expected a Mission: ${reply.type}`);

      return reply.missionId;
    };

    for (const name of ["Bread", "Gravy", "Honey"]) {
      const missionId = await start(name);

      await request(window, { type: "rename-mission", missionId, name });
    }

    const main = window.getByRole("navigation", { name: "Main", exact: true });
    const mission = (name: string) => main.getByRole("link", { name, exact: true });
    const highlight = main.locator('[data-slot="fluid-hover-highlight"]');

    const expectHighlighted = (name: string) =>
      expect
        .poll(async () => {
          const tops = await highlight.evaluateAll((elements) =>
            elements.map((element) => Math.round(element.getBoundingClientRect().top)),
          );

          const row = await mission(name).boundingBox();

          return row !== null && tops.length === 1 && tops[0] === Math.round(row.y);
        })
        .toBe(true);

    await main.getByRole("button", { name: "Kitchen", exact: true }).click();
    await mission("Gravy").hover();
    await expectHighlighted("Gravy");

    await start("Plan the menu");

    await expect(main.locator('[data-selection-key^="mission:"]')).toHaveText([
      "Bread",
      "Fixture conversation",
      "Gravy",
      "Honey",
    ]);

    await expectHighlighted("Fixture conversation");

    for (const name of ["Bread", "Gravy", "Honey", "Fixture conversation"]) {
      await mission(name).hover();
      await expectHighlighted(name);
    }
  });
});
