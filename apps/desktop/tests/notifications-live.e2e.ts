import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { choosePi, withPiDesktop, type PiFixture } from "./pi-fixture";

type RecordedNotification = { title?: string; body?: string };

declare global {
  // eslint-disable-next-line no-var
  var __shownNotifications: RecordedNotification[] | undefined;
  // eslint-disable-next-line no-var
  var __sawApproval: boolean | undefined;
}

type Application = {
  evaluate: <R>(fn: (electron: typeof import("electron")) => R) => Promise<R>;
};

async function recordShownNotifications(application: Application): Promise<void> {
  await application.evaluate((electron) => {
    const records: RecordedNotification[] = [];
    globalThis.__shownNotifications = records;

    const proto = electron.Notification.prototype;
    const originalShow = proto.show;

    proto.show = function patchedShow(this: Electron.Notification) {
      records.push({ title: this.title, body: this.body });

      return originalShow.call(this);
    };
  });
}

async function shown(application: Application): Promise<RecordedNotification[]> {
  return application.evaluate(() => globalThis.__shownNotifications ?? []);
}

async function enableNotifications(window: Page): Promise<void> {
  await window.evaluate(() => {
    localStorage.setItem("chef.notifications", "on");
    globalThis.dispatchEvent(
      new StorageEvent("storage", { key: "chef.notifications", newValue: "on" }),
    );
  });
}

async function startApprovalMission(window: Page, pi: PiFixture): Promise<void> {
  const prompt = "fixture:needs-approval";

  pi.server.script(prompt, (_sent, step) =>
    step === 0
      ? {
          chunks: [
            { delayMs: 2500 },
            { tool: { name: "bash", arguments: { command: "printf hi" } } },
          ],
        }
      : { text: "All done." },
  );

  const created = await window.evaluate(() =>
    globalThis.window.chef.request({ type: "create-project", name: "Kitchen", sources: [] }),
  );

  if (created.type !== "project-created") throw new Error("Expected a project");

  await window.evaluate(() => {
    globalThis.__sawApproval = false;
    globalThis.window.chef.onSnapshotChange(({ activity }) => {
      if (activity.some((entry) => entry.status === "awaiting-approval"))
        globalThis.__sawApproval = true;
    });
  });

  await window.getByRole("link", { name: "New mission", exact: true }).click();
  const form = window.getByRole("form", { name: "New mission", exact: true });

  await choosePi(window, form);
  await form.getByRole("button", { name: "Approval mode: Auto", exact: true }).click();
  await window.getByRole("menuitemradio", { name: "Ask before actions", exact: true }).click();
  await form.getByLabel("Prompt", { exact: true }).fill(prompt);
  await form.getByRole("button", { name: "Start thread", exact: true }).click();

  await expect(window).toHaveURL(/#\/missions\//);
}

async function approvalArrived(window: Page): Promise<void> {
  await expect
    .poll(() => window.evaluate(() => globalThis.__sawApproval), { timeout: 30_000 })
    .toBe(true);
}

test("fires a native notification when a mission needs approval and the user is on another page", async () => {
  test.setTimeout(120_000);

  await withPiDesktop(async (desktop, pi) => {
    const { window } = await pi.launch();

    await recordShownNotifications(desktop.application());
    await enableNotifications(window);
    await startApprovalMission(window, pi);

    await window.getByRole("link", { name: "Settings", exact: true }).click();

    await expect(window).toHaveURL(/#\/settings\//);

    await expect
      .poll(async () => (await shown(desktop.application())).map((entry) => entry.body), {
        timeout: 30_000,
      })
      .toContain("Needs your approval");

    const approval = (await shown(desktop.application())).find(
      (entry) => entry.body === "Needs your approval",
    );

    expect(approval?.title).toContain("Kitchen");

    console.log("NATIVE NOTIFICATION SHOWN:", JSON.stringify(approval));

    await desktop.close();
    await desktop.stopDaemon();
  });
});

test("stays silent while the user is watching the thread that needs approval", async () => {
  test.setTimeout(120_000);

  await withPiDesktop(async (desktop, pi) => {
    const { window } = await pi.launch();

    await recordShownNotifications(desktop.application());
    await enableNotifications(window);
    await startApprovalMission(window, pi);

    await expect(window.getByRole("region", { name: "Agent approval", exact: true })).toBeVisible({
      timeout: 30_000,
    });

    await approvalArrived(window);
    await window.waitForTimeout(1000);

    expect(await shown(desktop.application())).toEqual([]);

    console.log("WATCHING THE THREAD: no notification shown (suppressed)");

    await desktop.close();
    await desktop.stopDaemon();
  });
});

test("stays silent when the opt-in is off, even when the user is elsewhere", async () => {
  test.setTimeout(120_000);

  await withPiDesktop(async (desktop, pi) => {
    const { window } = await pi.launch();

    await recordShownNotifications(desktop.application());
    await startApprovalMission(window, pi);

    await window.getByRole("link", { name: "Settings", exact: true }).click();

    await expect(window).toHaveURL(/#\/settings\//);

    await approvalArrived(window);
    await window.waitForTimeout(1000);

    expect(await shown(desktop.application())).toEqual([]);

    console.log("OPT-IN OFF: no notification shown");

    await desktop.close();
    await desktop.stopDaemon();
  });
});
