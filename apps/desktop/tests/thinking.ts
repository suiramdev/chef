import type { Locator } from "@playwright/test";

export async function unfoldThinking(trace: Locator): Promise<void> {
  const line = trace.locator('[data-slot="agent-trace-trigger"]');

  if ((await line.getAttribute("aria-expanded")) === "false") await line.click();

  const earlier = trace.getByRole("button", { name: /^\d+ earlier steps?$/ });

  if ((await earlier.count()) > 0) await earlier.click();

  const folded = trace.locator(
    '[data-slot="agent-trace-group"] > button[aria-expanded="false"]:first-child',
  );

  while ((await folded.count()) > 0) await folded.first().click();
}
