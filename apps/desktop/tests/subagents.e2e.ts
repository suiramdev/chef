import { expect, test } from "@playwright/test";

import { missionSidebar } from "./mission-sidebar";
import { choosePi, withPiDesktop } from "./pi-fixture";
import { lastToolResult, lastUserText, type PiModelRequest } from "./pi-model-server";
import { openAgentWork, typingBubble, unfoldThinking } from "./thinking";

const asked = (tag: string) => (request: PiModelRequest) =>
  request.kind === "conversation" && lastUserText(request).includes(tag);

test("sub-agents started in a turn show live in the chain of thought with their task and latest step, then fold into it as actions, and their answers reach the agent", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (_desktop, pi) => {
    const prompt = "fixture:subagents";
    const shelf = "Read the labels on the pantry shelf. [task:shelf]";
    const jars = "Count the jars in the pantry. [task:jars]";

    pi.server.script(asked("[task:shelf]"), (_request, step) =>
      step === 0
        ? {
            chunks: [
              { reasoning: "Which shelf holds the labels?" },
              { hold: "shelf" },
              "Labels: jam, honey.",
            ],
          }
        : undefined,
    );

    pi.server.script(asked("[task:jars]"), () => ({ text: "Twelve jars." }));

    pi.server.script(asked(prompt), (request, step) =>
      step === 0
        ? {
            toolCall: {
              name: "run_subagents",
              arguments: {
                tasks: [
                  { task: shelf, readOnly: true },
                  { task: jars, readOnly: true },
                ],
              },
            },
          }
        : {
            text: lastToolResult(request)?.includes("Twelve jars.")
              ? "Both sub-agents reported back."
              : "A sub-agent's answer is missing.",
          },
    );

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await choosePi(window, form);
    await form.getByLabel("Prompt", { exact: true }).fill(prompt);
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await pi.server.waiting("shelf");

    const transcript = window.getByRole("log", { name: "Messages", exact: true });
    const work = await openAgentWork(window);
    const trace = work.locator('[data-slot="run-trace"]');

    await expect(transcript.getByRole("region", { name: /^Started / })).toHaveCount(0);
    await expect(typingBubble(transcript)).toHaveAccessibleName(/ is working: Sub-agent\./);

    await unfoldThinking(trace);

    const current = trace
      .locator('[data-slot="agent-trace-step"]')
      .filter({ hasText: "[task:shelf]" })
      .last();

    await expect(current).toContainText("Sub-agent");
    await expect(current).toContainText("Thinking");

    await window.screenshot({ path: test.info().outputPath("subagents-running.png") });

    pi.server.release("shelf");

    await expect(
      window.getByRole("article", { name: "Agent message", exact: true }).last(),
    ).toContainText("Both sub-agents reported back.", { timeout: 20_000 });

    await expect(trace.getByRole("button", { name: /^Thought for / })).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    const steps = trace
      .locator('[data-slot="agent-trace-step"]')
      .filter({ has: window.getByText("Sub-agent", { exact: true }) });

    const shelfRow = steps.filter({ hasText: "[task:shelf]" });
    const jarsRow = steps.filter({ hasText: "[task:jars]" });

    await expect(shelfRow).toHaveCount(1);
    await expect(jarsRow).toHaveCount(1);

    await shelfRow.getByRole("button").first().click();

    await expect(shelfRow).toContainText("Labels: jam, honey.");

    await shelfRow.getByRole("button", { name: "Open in Activity", exact: true }).click();

    const panel = missionSidebar(window).getByRole("region", { name: "Sub-agent", exact: true });

    await expect(panel.getByText(shelf, { exact: true }).first()).toBeVisible();
    await expect(panel.getByText("Tools: Read, Grep, Glob", { exact: true })).toBeVisible();

    await window.screenshot({ path: test.info().outputPath("subagent-panel.png") });
  });
});
