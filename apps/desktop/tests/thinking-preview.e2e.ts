import { expect, test } from "@playwright/test";

import { choosePi, withPiDesktop } from "./pi-fixture";
import { lastUserText } from "./pi-model-server";

const thought = [
  "Counting the jars on each shelf before deciding what to restock.",
  "The top shelf holds preserves, the middle one dried beans and lentils.",
  "The bottom shelf is mostly empty, so flour and sugar go there first.",
  "Then check the spice rack and note anything running low.",
].join("\n");

test("the live thinking preview types out its thought, folds to two lines on the chain of thought's grid and opens from its toggle", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script(
      (request) =>
        request.kind === "conversation" && lastUserText(request).includes("fixture:thinking"),
      () => ({ chunks: [{ reasoning: thought }, { hold: "thinking" }, "Larder stocked."] }),
    );

    const { window } = await pi.launch();

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await choosePi(window);
    await window.getByRole("combobox", { name: "Prompt", exact: true }).click();
    await window.keyboard.type("stock the larder fixture:thinking");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    const firstShown = await window.waitForFunction(
      () => document.querySelector('[data-slot="thinking-preview"] p')?.textContent?.length || 0,
      undefined,
      { timeout: 30_000 },
    );

    expect(await firstShown.jsonValue()).toBeLessThan(thought.length);

    const trace = window.locator('[data-slot="run-trace"]');
    const preview = trace.locator('[data-slot="thinking-preview"]');
    const text = preview.getByText(/^Counting the jars/);
    const expand = preview.getByRole("button", { name: "Expand thinking", exact: true });

    await expect(expand).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => text.textContent()).toBe(thought);
    await expect(expand).toHaveAttribute("aria-expanded", "false");

    const folded = (await text.locator("..").boundingBox())!;

    expect(folded.height).toBeLessThanOrEqual(41);

    await trace.locator('[data-slot="agent-trace-trigger"]').click();

    const titles = trace.locator('[data-slot="agent-trace-step"]').first();

    await expect(titles).toBeVisible();

    const [stepTitle, previewText] = await Promise.all([
      titles.getByText("Thinking", { exact: true }).first().boundingBox(),
      text.boundingBox(),
    ]);

    expect(Math.abs(stepTitle!.x - previewText!.x)).toBeLessThanOrEqual(1);

    await window.mouse.move(0, 0);
    await desktop.screenshot(test.info().outputPath("thinking-folded.png"));

    await expand.click();

    const collapse = preview.getByRole("button", { name: "Collapse thinking", exact: true });

    await expect(collapse).toHaveAttribute("aria-expanded", "true");
    await expect
      .poll(async () => (await text.locator("..").boundingBox())!.height)
      .toBeGreaterThan(70);

    await desktop.screenshot(test.info().outputPath("thinking-open.png"));

    await collapse.click();

    await expect
      .poll(async () => (await text.locator("..").boundingBox())!.height)
      .toBeLessThanOrEqual(41);

    await expect(text).toBeVisible();

    pi.server.release("thinking");
  });
});
