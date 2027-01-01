import { readFile } from "node:fs/promises";
import path from "node:path";

import type { ThreadEvent } from "@chef/domain";
import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { chooseModel, withModelDesktop } from "./model-fixture";
import { lastToolResult } from "./model-server";
import { openAgentWork } from "./thinking";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected snapshot");
  return reply.snapshot;
}

async function events(window: Page, missionId: string): Promise<ThreadEvent[]> {
  const collected: ThreadEvent[] = [];
  let cursor = 0;

  for (;;) {
    const reply = await request(window, { type: "thread", missionId, after: cursor });

    if (reply.type !== "thread-state") throw new Error("Expected thread replay");
    collected.push(...reply.events);

    if (reply.cursor >= reply.watermark) return collected;
    cursor = reply.cursor;
  }
}

test("the approval setting defaults to auto, runs commands without approval cards, survives restart, switching to ask restores approvals, and YOLO never asks for permission", async () => {
  test.setTimeout(150_000);
  await withModelDesktop(async (desktop, fixture) => {
    const prompt = "fixture:primary-approval";

    fixture.server.script(prompt, (sent, step) =>
      step === 0
        ? { toolCall: { name: "bash", arguments: { command: "printf approval-check" } } }
        : {
            text: lastToolResult(sent)?.includes("denied")
              ? "The requested tool was denied."
              : "The requested tool was allowed.",
          },
    );

    let { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const created = await request(window, {
      type: "create-project",
      name: "Approval modes",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });
    const harness = form.getByRole("button", { name: /^Model: / });

    await expect(harness).toHaveAccessibleName(/^Model: OpenCode/);

    await chooseModel(window, form);

    await expect(form.getByRole("button", { name: /^Approval mode/ })).toHaveCount(0);

    await window.evaluate(() => {
      document.body.dataset.sawAwaitingApproval = "false";
      globalThis.window.chef.onSnapshotChange(({ activity }) => {
        if (activity.some((item) => item.status === "awaiting-approval"))
          document.body.dataset.sawAwaitingApproval = "true";
      });
    });

    await form.getByLabel("Prompt", { exact: true }).fill(prompt);
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);

    const locate = (page: typeof window) => ({
      approval: page.getByRole("region", { name: "Agent approval", exact: true }),
      activity: page.getByRole("region", { name: "Agent activity", exact: true }),
      messages: page.getByRole("article", { name: "Agent message", exact: true }),
    });

    let { approval, activity, messages } = locate(window);

    await expect(messages.last()).toContainText("The requested tool was allowed.", {
      timeout: 20_000,
    });

    await expect(approval).toHaveCount(0);

    const autoSummary = activity.getByRole("button", { name: /^Thought for / });

    await openAgentWork(window);
    await autoSummary.click();

    await expect(activity.getByRole("listitem")).toContainText("Ran a command");
    await expect(activity.getByRole("listitem")).toContainText("printf approval-check");
    await expect(activity).not.toContainText("Waiting for your approval");

    const started = await snapshot(window);
    const mission = started.missions.find((item) => item.projectId === created.projectId);

    if (!mission) throw new Error("Expected the durable Mission");

    expect(mission.approvalMode).toBe("auto");
    expect(
      (await events(window, mission.id)).filter((event) => event.type === "approval-requested"),
    ).toHaveLength(0);

    expect(await window.evaluate(() => document.body.dataset.sawAwaitingApproval)).toBe("false");

    await desktop.close();
    await desktop.stopDaemon();
    ({ window } = await fixture.launch());
    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate((missionId) => {
      location.hash = `/missions/${missionId}`;
    }, mission.id);

    await expect(window.getByRole("heading", { name: mission.name, exact: true })).toBeVisible();

    ({ approval, activity, messages } = locate(window));

    const chat = window.getByRole("form", { name: "Send message", exact: true });

    await expect(chat.getByRole("button", { name: /^Approval mode/ })).toHaveCount(0);

    await window.evaluate(() => {
      location.hash = "/settings/behavior";
    });

    const setting = window.getByRole("group", { name: "Approve agent actions", exact: true });
    const autoOption = setting.getByRole("button", { name: "Auto", exact: true });
    const askOption = setting.getByRole("button", { name: "Ask", exact: true });

    await expect(autoOption).toHaveAttribute("aria-pressed", "true");

    await askOption.click();

    await expect(askOption).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await snapshot(window)).threadSettings.approvalMode).toBe("ask");

    await window.evaluate((missionId) => {
      location.hash = `/missions/${missionId}`;
    }, mission.id);

    await expect(window.getByRole("heading", { name: mission.name, exact: true })).toBeVisible();

    await chat.getByLabel("Message", { exact: true }).fill(prompt);
    await chat.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(approval).toBeVisible({ timeout: 20_000 });
    await expect(approval.locator("pre")).toHaveText("printf approval-check");

    await openAgentWork(window);

    await expect(
      activity.last().getByRole("button", { name: "Waiting for your approval", exact: true }),
    ).toBeVisible();

    const navigation = window.getByRole("navigation", { name: "Main", exact: true });

    await navigation
      .getByRole("button", { name: "More actions for Missions", exact: true })
      .click();

    await window.getByRole("menuitem", { name: "Sort by", exact: true }).click();
    await window.getByRole("menuitemradio", { name: "Mission status", exact: true }).click();
    const byMissionStatus = navigation.getByRole("list", {
      name: "Missions by mission status",
      exact: true,
    });

    const missionIn = (section: RegExp) =>
      byMissionStatus
        .getByRole("listitem")
        .filter({ has: window.getByRole("button", { name: section }) })
        .locator(`a[href$="/missions/${mission.id}"]`);

    await expect(missionIn(/^Waiting for approval/)).toBeVisible();

    await desktop.screenshot(test.info().outputPath("missions-by-mission-status.png"));

    expect(
      (await events(window, mission.id)).filter((event) => event.type === "approval-requested"),
    ).toHaveLength(1);

    await expect
      .poll(
        async () =>
          (await snapshot(window)).missions.find((item) => item.id === mission.id)?.approvalMode,
      )
      .toBe("ask");

    await approval.getByRole("button", { name: "Allow once", exact: true }).click();

    await expect(approval).toHaveCount(0);
    await expect(messages).toHaveCount(2);
    await expect(missionIn(/^Completed/)).toBeVisible();
    await expect(missionIn(/^Waiting for approval/)).toHaveCount(0);
    await expect(messages.last()).toContainText("The requested tool was allowed.");
    await expect(activity.last().getByRole("button", { name: /^Thought for / })).toBeVisible();

    // SAFETY: both commands are ones auto guards, chosen to stay inside the test's temp directory: the force push has no repository or remote to reach.
    const yoloPrompt = "fixture:yolo-approval";
    const sensitive = path.join(desktop.directory, ".npmrc");
    const push = "git push --force origin main || true";

    fixture.server.script(yoloPrompt, (sent, step) =>
      step === 0
        ? { toolCall: { name: "bash", arguments: { command: `printf yolo-check > ${sensitive}` } } }
        : step === 1
          ? { toolCall: { name: "bash", arguments: { command: push } } }
          : {
              text: lastToolResult(sent)?.includes("denied")
                ? "A guarded command was denied."
                : "The guarded commands ran.",
            },
    );

    await window.evaluate(() => {
      location.hash = "/settings/behavior";
    });

    const yoloOption = setting.getByRole("button", { name: "YOLO", exact: true });

    await yoloOption.click();

    await expect(yoloOption).toHaveAttribute("aria-pressed", "true");
    await expect(askOption).toHaveAttribute("aria-pressed", "false");
    await expect(
      window.getByText(
        "Agents never ask for permission, even for dangerous commands. Use with care.",
        { exact: true },
      ),
    ).toBeVisible();

    await expect
      .poll(async () => (await snapshot(window)).threadSettings.approvalMode)
      .toBe("yolo");

    await window.evaluate((missionId) => {
      location.hash = `/missions/${missionId}`;
    }, mission.id);

    await expect(window.getByRole("heading", { name: mission.name, exact: true })).toBeVisible();

    await chat.getByLabel("Message", { exact: true }).fill(yoloPrompt);
    await chat.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(messages.last()).toContainText("The guarded commands ran.", { timeout: 20_000 });
    await expect(approval).toHaveCount(0);

    expect(await readFile(sensitive, "utf8")).toBe("yolo-check");
    expect(
      (await events(window, mission.id)).filter((event) => event.type === "approval-requested"),
    ).toHaveLength(1);

    await expect
      .poll(
        async () =>
          (await snapshot(window)).missions.find((item) => item.id === mission.id)?.approvalMode,
      )
      .toBe("yolo");
  });
});
