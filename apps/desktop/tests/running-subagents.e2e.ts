import { expect, test } from "@playwright/test";

import { choosePi, withPiDesktop } from "./pi-fixture";
import { firstUserText, toolResults } from "./pi-model-server";

test("the Mission lists its running subagents above the composer, links each to its delegated mission, and clears the list once they finish", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const mission = "Inspect the pantry fixture:child-gated";

    pi.server.script(
      (sent) => sent.kind === "child" && firstUserText(sent).includes("fixture:child-gated"),
      () => ({
        chunks: [
          "before-close",
          { hold: "closed" },
          " while-closed",
          { hold: "reopened" },
          " after-reopen gated-done",
        ],
      }),
    );

    pi.server.script("fixture:delegate", (sent, step) =>
      step === 0
        ? { toolCall: { name: "delegate", arguments: { task: mission, tools: ["Read"] } } }
        : { text: `Delegations: ${toolResults(sent).join(" | ")}` },
    );

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const created = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Subagents", sources: [] }),
    );

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const harness = window.getByRole("button", { name: /^Model: / });

    await expect(harness).toHaveAccessibleName(/^Model: Fixture Lab/);

    await choosePi(window);

    await window.getByLabel("Prompt", { exact: true }).fill("Check the pantry fixture:delegate");

    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    const running = window.getByRole("region", { name: "Running subagents", exact: true });
    const delegated = window.getByRole("region", { name: "Delegated mission", exact: true });

    await expect(running).toBeVisible({ timeout: 20_000 });
    await expect(running.getByRole("status")).toHaveText("1 subagent running");

    const row = running.getByRole("listitem");

    await expect(row).toHaveCount(1);
    await expect(row).toContainText(mission);
    await expect(row).toContainText(/Running · No tool calls yet · \d+s/);

    // SAFETY: a running delegated mission is a collapsed disclosure; its output is shown only once the reader opens it.
    await delegated.getByRole("button", { expanded: false }).click();

    await expect(delegated.getByText("before-close", { exact: true })).toBeVisible();

    await delegated.getByRole("button", { expanded: true }).click();

    await expect(delegated.getByRole("button", { expanded: false })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("running-subagents.png"));

    const show = row.getByRole("button", {
      name: `Show delegated mission: ${mission}`,
      exact: true,
    });

    await show.focus();
    await show.press("Enter");

    await expect(delegated).toBeFocused();
    await expect(delegated).toBeInViewport();

    await desktop.resize(720, 600);

    await expect(row).toBeInViewport();
    await expect(window.getByRole("button", { name: "Stop agent", exact: true })).toBeInViewport();

    await desktop.resize(1280, 900);

    pi.server.release("closed");
    pi.server.release("reopened");

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await expect(running).toHaveCount(0);
    await expect(
      delegated.getByRole("button", { name: "Delegated mission · Completed", exact: true }),
    ).toBeVisible();
  });
});
