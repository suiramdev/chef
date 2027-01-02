import { expect, test } from "@playwright/test";

import { openFooterLink } from "./desktop-fixture";
import { withModelDesktop } from "./model-fixture";

test("page tabs keep the New mission and follow-up drafts while switching to Settings and back", async () => {
  test.setTimeout(90_000);
  await withModelDesktop(async (_desktop, fixture) => {
    const { window } = await fixture.launch();

    const created = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Tabs", sources: [] }),
    );

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    const tabs = window.getByRole("tablist", { name: "Open pages", exact: true });
    const tab = (name: string) => tabs.getByRole("tab", { name, exact: true });
    const newMission = window.getByRole("form", { name: "New mission", exact: true });
    const prompt = newMission.getByLabel("Prompt", { exact: true });

    await window.getByRole("link", { name: "New mission", exact: true }).click();

    await expect(window.getByRole("combobox", { name: "Project", exact: true })).toContainText(
      "Tabs",
    );

    await expect(prompt).toBeFocused();
    await expect(tabs.getByRole("tab")).toHaveCount(1);
    await expect(tabs.getByRole("button", { name: /^Close tab/ })).toHaveCount(0);

    await prompt.pressSequentially("Keep this draft");
    await openFooterLink(window, "Settings");

    await expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
    await expect(newMission).toBeHidden();

    await window.getByRole("link", { name: "Appearance", exact: true }).click();

    await expect(tabs.getByRole("tab")).toHaveCount(2);

    await tab("New mission").click();

    await expect(prompt).toHaveText("Keep this draft");
    await expect(window).toHaveURL(/#\/(\?.*)?$/);

    await tab("New mission").press("ArrowRight");

    await expect(tab("Settings")).toBeFocused();
    await expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
    await expect(window).toHaveURL(/#\/settings\/appearance$/);

    await tab("Settings").press("ArrowLeft");

    await expect(tab("New mission")).toHaveAttribute("aria-selected", "true");
    await expect(prompt).toHaveText("Keep this draft");

    await newMission.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);
    await expect(tabs.getByRole("tab")).toHaveCount(2);
    await expect(tabs.getByRole("tab").first()).toHaveAttribute("aria-selected", "true");
    await expect(tabs.getByRole("tab").last()).toHaveAccessibleName("Settings");

    const followUp = window.getByRole("form", { name: "Send message", exact: true });
    const message = followUp.getByLabel("Message", { exact: true });

    await expect(followUp.getByRole("button", { name: "Send message", exact: true })).toBeEnabled({
      timeout: 20_000,
    });

    await message.click();
    await message.pressSequentially("Season it twice");
    await tab("Settings").click();

    await expect(followUp).toBeHidden();

    await tabs.getByRole("tab").first().click();

    await expect(message).toHaveText("Season it twice");

    await tab("Settings").hover();
    await tabs.getByRole("button", { name: "Close tab: Settings", exact: true }).click();

    await expect(tabs.getByRole("tab")).toHaveCount(1);
    await expect(message).toHaveText("Season it twice");

    await window.getByRole("link", { name: "New mission", exact: true }).click();

    await expect(tabs.getByRole("tab")).toHaveCount(2);
    await expect(prompt).toHaveText("");

    await tab("New mission").click({ button: "middle" });

    await expect(tabs.getByRole("tab")).toHaveCount(1);
    await expect(message).toHaveText("Season it twice");

    const menuItem = (name: string) => window.getByRole("menuitem", { name, exact: true });

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await openFooterLink(window, "Settings");

    await expect(tabs.getByRole("tab")).toHaveCount(3);

    await tab("New mission").click({ button: "right" });

    await expect(menuItem("Close tabs to the left")).toBeEnabled();
    await expect(menuItem("Close tabs to the right")).toBeEnabled();

    await menuItem("Close tabs to the right").click();

    await expect(tabs.getByRole("tab")).toHaveCount(2);
    await expect(tab("New mission")).toHaveAttribute("aria-selected", "true");

    await tab("New mission").click({ button: "right" });

    await expect(menuItem("Close tabs to the right")).toBeDisabled();

    await menuItem("Close other tabs").click();

    await expect(tabs.getByRole("tab")).toHaveCount(1);
    await expect(tab("New mission")).toHaveAttribute("aria-selected", "true");

    await tab("New mission").click({ button: "right" });

    await expect(menuItem("Close")).toBeDisabled();
    await expect(menuItem("Close other tabs")).toBeDisabled();

    await window.keyboard.press("Escape");
    await openFooterLink(window, "Settings");
    await tab("Settings").click({ button: "right" });
    await menuItem("Close tabs to the left").click();

    await expect(tabs.getByRole("tab")).toHaveCount(1);
    await expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
  });
});

test("only the conversations shown last stay loaded, and one left behind comes back with its draft", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (_desktop, fixture) => {
    const { window, account } = await fixture.launch();

    const start = (prompt: string) =>
      window.evaluate(
        async ([text, agentAccountId]) => {
          const reply = await globalThis.window.chef.request({
            type: "start-mission",
            projectId: null,
            agentAccountId,
            mode: "checkout",
            prompt: text,
            context: { mentions: [], attachmentIds: [] },
            model: null,
            effort: null,
            approvalMode: "auto",
          });

          if (reply.type !== "mission-started") throw new Error(JSON.stringify(reply));

          return reply.missionId;
        },
        [prompt, account.id] as const,
      );

    const show = async (missionId: string) => {
      await window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, missionId);

      await expect(
        window.getByText("Fixture streamed reply.").filter({ visible: true }),
      ).toBeVisible({ timeout: 20_000 });
    };

    const loaded = window.locator('form[aria-label="Send message"]');
    const message = window
      .getByRole("form", { name: "Send message", exact: true })
      .getByLabel("Message", { exact: true });

    const transcript = window.getByRole("region", { name: "Conversation transcript", exact: true });
    const scrollTop = () => transcript.evaluate((element) => element.scrollTop);

    const drafted = await start("Simmer the stock");
    const reading = await start(
      Array.from({ length: 120 }, (_, step) => `Step ${step + 1}: stir.`).join("\n\n"),
    );

    await show(drafted);
    await message.click();
    await message.pressSequentially("Add bay leaves");

    await show(reading);
    await transcript.hover();
    await window.mouse.wheel(0, -600);

    await expect(window.getByRole("button", { name: "Jump to latest", exact: true })).toBeVisible();

    const position = await scrollTop();

    for (const dish of ["Bread", "Soup", "Salad", "Tart", "Tea"]) await show(await start(dish));

    await expect(loaded).toHaveCount(6);

    await show(reading);

    await expect.poll(scrollTop).toBe(position);

    await show(drafted);

    await expect(transcript.getByText("Simmer the stock")).toBeVisible();
    await expect(message).toHaveText("Add bay leaves");
    await expect(loaded).toHaveCount(5);
  });
});
