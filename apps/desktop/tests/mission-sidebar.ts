import type { Locator, Page } from "@playwright/test";

export type MissionTool = "Activity" | "Changes" | "Terminal";

export const missionSidebar = (window: Page): Locator =>
  window.getByRole("complementary", { name: "Mission sidebar", exact: true });

export const missionTitle = (window: Page): Locator =>
  window.getByRole("heading", { level: 1 }).getByRole("button");

const toggle = (window: Page) =>
  window.getByRole("button", { name: "Mission sidebar", exact: true });

const expand = async (button: Locator) => {
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
};

export async function openMissionTool(window: Page, tool: MissionTool): Promise<void> {
  await expand(toggle(window));

  if (tool === "Terminal")
    await expand(missionSidebar(window).getByRole("button", { name: "Terminal", exact: true }));
  else
    await missionSidebar(window)
      .getByRole("tab", { name: new RegExp(`^${tool}(, \\d+)?$`) })
      .click();
}

export async function closeMissionSidebar(window: Page): Promise<void> {
  if ((await toggle(window).getAttribute("aria-expanded")) === "true") await toggle(window).click();
}

export const subagentPrompt = (task: string) =>
  `Your task, from the agent that started you:\n${task}`;

export async function openSubagents(window: Page): Promise<Locator> {
  await openMissionTool(window, "Activity");

  return missionSidebar(window)
    .getByRole("region", { name: "Sub-agents", exact: true })
    .getByRole("listitem");
}

export const subagentPanel = (window: Page): Locator =>
  missionSidebar(window).getByRole("region", { name: "Sub-agent", exact: true });

export const backToActivity = (window: Page): Promise<void> =>
  missionSidebar(window).getByRole("button", { name: "Back to Activity", exact: true }).click();
