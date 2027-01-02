import type { Locator, Page } from "@playwright/test";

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

export async function openAgentWork(window: Page): Promise<Locator> {
  const toggle = window.getByRole("button", { name: /^(Mission|Agent) sidebar$/ });

  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();

  const sidebar = window.getByRole("complementary", { name: /^(Mission|Agent) sidebar$/ });

  await sidebar.getByRole("tab", { name: /^Activity(, \d+)?$/ }).click();

  return sidebar.getByRole("region", { name: "Agent work", exact: true });
}

export const typingBubble = (scope: Page | Locator): Locator =>
  scope.getByRole("button", { name: / is working(: .+)?\. Show thoughts$/ });

export const peekedThoughts = (window: Page): Locator =>
  window.getByRole("dialog", { name: "Agent thoughts", exact: true });
