import { expect, test } from "@playwright/test";

import { chooseModel, withModelDesktop } from "./model-fixture";
import { submit } from "./model-server";
import { openAgentWork } from "./thinking";

const working = [
  { title: "Read the pantry", status: "done" },
  { title: "Fix the hinge", status: "in-progress" },
  { title: "Label the shelves", status: "pending" },
];

const finished = working.map((task) => ({ ...task, status: "done" }));

test("an agent's update_tasks list shows as one checklist in the sidebar's Activity tab, replaced as the agent checks tasks off", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (_desktop, fixture) => {
    const prompt = "fixture:task-list";

    fixture.server.generate("title", () =>
      submit({ title: "Pantry steps", type: "fix", branch: "pantry-steps" }),
    );

    fixture.server.script(prompt, (_sent, step) =>
      step === 0
        ? { toolCall: { name: "update_tasks", arguments: { tasks: working } } }
        : step === 1
          ? {
              chunks: [
                { hold: "checked" },
                { tool: { name: "update_tasks", arguments: { tasks: finished } } },
              ],
            }
          : { text: "The pantry is fixed." },
    );

    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await chooseModel(window, form);
    await form.getByLabel("Prompt", { exact: true }).fill(prompt);
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    const transcript = window.getByRole("log", { name: "Messages", exact: true });

    await fixture.server.waiting("checked");

    const work = await openAgentWork(window);
    const tasks = work.getByRole("region", { name: /^Tasks · / });

    await expect(tasks).toHaveAccessibleName("Tasks · 1 of 3");
    await expect(tasks.getByRole("listitem")).toHaveText([
      "Done: Read the pantry",
      "In progress: Fix the hinge",
      "Pending: Label the shelves",
    ]);

    await expect(transcript).not.toContainText("Fix the hinge");
    await expect(transcript.getByText("update_tasks")).toHaveCount(0);

    await window.screenshot({ path: test.info().outputPath("task-list.png") });

    fixture.server.release("checked");

    await expect(
      window.getByRole("article", { name: "Agent message", exact: true }).last(),
    ).toContainText("The pantry is fixed.", { timeout: 20_000 });

    await expect(tasks).toHaveCount(1);
    await expect(tasks).toHaveAccessibleName("Tasks · 3 of 3");
    await expect(tasks.getByRole("listitem")).toHaveText(
      finished.map((task) => `Done: ${task.title}`),
    );
  });
});
