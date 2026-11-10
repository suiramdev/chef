import { readFile } from "node:fs/promises";
import path from "node:path";

import type { ThreadEvent } from "@chef/domain";
import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { choosePi, withPiDesktop } from "./pi-fixture";
import { lastToolResult } from "./pi-model-server";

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

test("the approval setting defaults to auto, runs commands without approval cards, survives restart, switching to ask restores approvals, and YOLO only asks before a critical command", async () => {
  test.setTimeout(150_000);
  await withPiDesktop(async (desktop, pi) => {
    const prompt = "fixture:primary-approval";

    pi.server.script(prompt, (sent, step) =>
      step === 0
        ? { toolCall: { name: "bash", arguments: { command: "printf approval-check" } } }
        : {
            text: lastToolResult(sent)?.includes("denied")
              ? "The requested tool was denied."
              : "The requested tool was allowed.",
          },
    );

    let { window } = await pi.launch();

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

    await expect(harness).toHaveAccessibleName(/^Model: Fixture Lab/);

    await choosePi(window, form);

    await expect(form.getByRole("button", { name: /^Approval mode/ })).toHaveCount(0);

    await window.evaluate(() => {
      document.body.dataset.sawAwaitingApproval = "false";
      globalThis.window.chef.onSnapshotChange(({ activity }) => {
        if (activity.some((item) => item.status === "awaiting-approval"))
          document.body.dataset.sawAwaitingApproval = "true";
      });
    });

    await form.getByLabel("Prompt", { exact: true }).fill(prompt);
    await form.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);

    const locate = (page: typeof window) => ({
      approval: page.getByRole("region", { name: "Agent approval", exact: true }),
      activity: page.getByRole("region", { name: "Agent activity", exact: true }),
      messages: page.getByRole("article", { name: "Pi message", exact: true }),
    });

    let { approval, activity, messages } = locate(window);

    await expect(messages.last()).toContainText("The requested tool was allowed.", {
      timeout: 20_000,
    });

    await expect(approval).toHaveCount(0);

    const autoSummary = activity.getByRole("button", {
      name: "1 tool · 1 completed",
      exact: true,
    });

    await autoSummary.click();

    await expect(activity.getByRole("listitem")).toContainText("Completed");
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
    ({ window } = await pi.launch());
    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate((missionId) => {
      location.hash = `/missions/${missionId}`;
    }, mission.id);

    await expect(window.getByRole("heading", { name: mission.name, exact: true })).toBeVisible();

    ({ approval, activity, messages } = locate(window));

    const chat = window.getByRole("form", { name: "Send message", exact: true });

    await expect(chat.getByRole("button", { name: /^Approval mode/ })).toHaveCount(0);

    await window.evaluate(() => {
      location.hash = "/settings/general";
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
    await expect(activity.last().getByRole("status")).toHaveText("Waiting for your approval");

    await activity.last().getByRole("button", { expanded: false }).click();

    await expect(activity.last().getByRole("listitem")).toContainText("Waiting for your approval");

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
    await expect(messages.last()).toContainText("The requested tool was allowed.");
    await expect(
      activity.last().getByRole("button", { name: "1 tool · 1 completed", exact: true }),
    ).toBeVisible();

    // SAFETY: the critical removal names a path that does not exist, so nothing is lost even if a regression let it run.
    const yoloPrompt = "fixture:yolo-approval";
    const sensitive = path.join(desktop.directory, ".npmrc");
    const removal = "rm -rf /chef-yolo-e2e-missing";

    pi.server.script(yoloPrompt, (sent, step) =>
      step === 0
        ? { toolCall: { name: "bash", arguments: { command: `printf yolo-check > ${sensitive}` } } }
        : step === 1
          ? { toolCall: { name: "bash", arguments: { command: removal } } }
          : {
              text: lastToolResult(sent)?.includes("denied")
                ? "The critical removal was denied."
                : "The critical removal ran.",
            },
    );

    await window.evaluate(() => {
      location.hash = "/settings/general";
    });

    const yoloOption = setting.getByRole("button", { name: "YOLO", exact: true });

    await yoloOption.click();

    await expect(yoloOption).toHaveAttribute("aria-pressed", "true");
    await expect(askOption).toHaveAttribute("aria-pressed", "false");
    await expect(
      window.getByText(
        "Agents never ask, except before removing a critical path, running as administrator or running a downloaded script.",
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

    await expect(approval).toBeVisible({ timeout: 20_000 });
    await expect(approval.locator("pre")).toHaveText(removal);
    await expect(approval).toContainText("Removes a critical path: /chef-yolo-e2e-missing.");

    expect(await readFile(sensitive, "utf8")).toBe("yolo-check");
    expect(
      (await events(window, mission.id)).filter((event) => event.type === "approval-requested"),
    ).toHaveLength(2);

    await approval.getByRole("button", { name: "Deny", exact: true }).click();

    await expect(approval).toHaveCount(0);
    await expect(messages.last()).toContainText("The critical removal was denied.");
    await expect
      .poll(
        async () =>
          (await snapshot(window)).missions.find((item) => item.id === mission.id)?.approvalMode,
      )
      .toBe("yolo");
  });
});
