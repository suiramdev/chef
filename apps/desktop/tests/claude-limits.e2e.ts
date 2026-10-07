import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { symlink } from "node:fs/promises";
import path from "node:path";

import type { ConversationEvent } from "@chef/domain";
import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { installClaudeFixture } from "./claude-fixture";
import { expectReachableWithoutScrolling, withDesktop } from "./desktop-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected authoritative snapshot");

  return reply.snapshot;
}

async function history(window: Page, threadId: string) {
  const reply = await request(window, { type: "conversation", threadId, after: 0 });

  if (reply.type !== "conversation-state") throw new Error("Expected durable conversation replay");

  return {
    thread: reply.thread,
    events: reply.events,
    cursor: reply.cursor,
    watermark: reply.watermark,
  };
}

async function settledHistory(window: Page, threadId: string, status: "completed" | "failed") {
  await expect
    .poll(
      async () =>
        (await history(window, threadId)).events
          .filter((event) => event.type === "run-status")
          .at(-1)?.status,
    )
    .toBe(status);

  return history(window, threadId);
}

async function accountStatus(window: Page, agentAccountId: string) {
  const reply = await request(window, { type: "agent-account-status", agentAccountId });

  if (reply.type !== "agent-account-status") throw new Error("Expected native account status");

  return reply.status;
}

async function openThread(window: Page, threadId: string) {
  await window.evaluate((id) => {
    location.hash = `/threads/${id}`;
  }, threadId);
}

async function controlledEnvironment(directory: string) {
  const fixture = await installClaudeFixture(directory);
  await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
  await symlink(
    execFileSync("which", ["git"], { encoding: "utf8" }).trim(),
    path.join(fixture.binDirectory, "git"),
  );

  const inheritedSources = Object.fromEntries(
    Object.keys(process.env)
      .filter((key) =>
        /^(ANTHROPIC_|CLAUDE_|AWS_|GOOGLE_|GCLOUD_|CLOUDSDK_|AZURE_|OPENAI_|CODEX_|CCR_)/i.test(
          key,
        ),
      )
      .map((key) => [key, undefined]),
  );

  return {
    ...inheritedSources,
    PATH: fixture.binDirectory,
    CHEF_NODE_EXECUTABLE: process.execPath,
    CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    CHEF_FIXTURE_PID_FILE: fixture.pidFile,
    CHEF_FIXTURE_NATIVE_STATE_DIR: path.join(directory, "controlled-native-state"),
    CLAUDE_CONFIG_DIR: path.join(directory, "controlled-default-profile"),
    ANTHROPIC_CONFIG_DIR: path.join(directory, "controlled-default-profile", "anthropic"),
    CLAUDE_SECURESTORAGE_CONFIG_DIR: undefined,
    ANTHROPIC_API_KEY: "fixture-api-key",
  };
}

test("native subscription limit survives reload and only explicit alternate-account prefill creates a new Thread", async () => {
  test.skip(process.platform === "win32", "The controlled native executable is POSIX-only");
  test.setTimeout(120_000);

  await withDesktop(async (desktop) => {
    const environment = await controlledEnvironment(desktop.directory);
    const window = await desktop.launch(environment);
    const project = await request(window, {
      type: "create-project",
      name: "Native usage windows",
      sources: [],
    });

    if (project.type !== "project-created")
      throw new Error("Expected actual account Project creation");

    const unrelatedProject = await request(window, {
      type: "create-project",
      name: "Different Project",
      sources: [],
    });

    if (unrelatedProject.type !== "project-created")
      throw new Error("Expected a second actual Project");

    const createProfile = async (name: string) => {
      const created = await request(window, {
        type: "create-agent-account",
        harnessId: "claude",
        name,
      });

      if (created.type !== "agent-account-created")
        throw new Error("Expected actual private profile creation");

      const command = (await accountStatus(window, created.agentAccountId)).loginCommand;

      if (!command) throw new Error("The owned fixture profile has no native login command");

      execFileSync("/bin/sh", ["-c", command], { env: { ...process.env, ...environment } });

      expect(await accountStatus(window, created.agentAccountId)).toMatchObject({
        available: true,
        authentication: "ready",
        authKind: "subscription",
      });

      return created.agentAccountId;
    };

    const accountA = await createProfile("Limited Claude");
    const accountB = await createProfile("Other subscription Claude");
    const initial = await snapshot(window);
    const apiDefault = initial.agentAccounts.find(
      (account) => account.harnessId === "claude" && account.configDirectory === null,
    )!;

    expect(await accountStatus(window, apiDefault.id)).toMatchObject({
      authentication: "ready",
      authKind: "api-key",
    });

    await window.getByRole("link", { name: "Settings", exact: true }).click();
    await window.getByRole("link", { name: "Agent accounts", exact: true }).click();
    await window.getByRole("button", { name: "Refresh accounts", exact: true }).click();
    await window.getByRole("link", { name: "Exit settings", exact: true }).click();

    await window.evaluate((id) => {
      location.hash = `/?projectId=${id}`;
    }, project.projectId);

    const selector = window.getByRole("combobox", { name: "Agent account", exact: true });

    await expect(selector).toBeEnabled();

    await selector.click();
    await window.getByRole("option", { name: /^Limited Claude\b/ }).click();
    const marker = `LIMITED_NATIVE_${randomUUID()}`;
    await window.getByLabel("Prompt", { exact: true }).fill(`Remember marker: ${marker}`);
    await window.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window).toHaveURL(/\/threads\/[0-9a-f-]+$/);

    const limited = (await snapshot(window)).threads.find(
      (thread) => thread.agentAccountId === accountA,
    )!;

    await settledHistory(window, limited.id, "completed");
    await window.getByLabel("Message", { exact: true }).fill(
      `fixture:usage-limit=${JSON.stringify({
        phase: "response",
        info: { status: "rejected", rateLimitType: "five_hour", resetsAt: 1_700_000_000 },
      })}`,
    );

    await window.getByRole("button", { name: "Send message", exact: true }).click();
    const failed = await settledHistory(window, limited.id, "failed");

    expect(failed.thread.agentAccountId).toBe(accountA);

    const notice = window.getByRole("status", { name: "Usage limit", exact: true });
    const reset = notice.locator("time");
    const newThread = notice.getByRole("button", {
      name: "New thread on another account",
      exact: true,
    });

    await expect(notice).toBeVisible();
    await expect(reset).toBeVisible();
    await expect(reset).toHaveAttribute("datetime", "2023-11-14T22:13:20.000Z");
    await expect(newThread).toBeEnabled();

    await window.reload();

    await expect(notice).toBeVisible();
    await expect(reset).toBeVisible();
    await expect(reset).toHaveAttribute("datetime", "2023-11-14T22:13:20.000Z");
    expect(await history(window, limited.id)).toEqual(failed);

    for (const theme of ["Light", "Dark"]) {
      await desktop.resize(1280, 900);
      await window.getByRole("link", { name: "Settings", exact: true }).click();
      await window.getByRole("link", { name: "Appearance", exact: true }).click();
      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name: theme, exact: true })
        .click();

      await openThread(window, limited.id);
      await desktop.resize(720, 600, 2);
      await newThread.focus();

      await expect(reset).toBeInViewport();

      await expectReachableWithoutScrolling(newThread);
      await desktop.screenshot(
        path.join(
          process.env.CHEF_CLAUDE_LIMIT_PROOF_DIR ?? test.info().outputDir,
          `native-usage-limit-${theme.toLowerCase()}-720-200-percent.png`,
        ),
      );
    }

    await desktop.resize(1280, 900);
    const beforePrefill = await snapshot(window);
    await newThread.click();

    await expect(
      window.getByRole("button", { name: "Start conversation", exact: true }),
    ).toBeVisible();

    await expect(selector).toContainText("Other subscription Claude");
    expect((await snapshot(window)).threads).toEqual(beforePrefill.threads);
    expect(await history(window, limited.id)).toEqual(failed);

    const otherMarker = `OTHER_NATIVE_${randomUUID()}`;
    await window.getByLabel("Prompt", { exact: true }).fill(`Remember marker: ${otherMarker}`);
    await window.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window).toHaveURL(/\/threads\/[0-9a-f-]+$/);

    const other = (await snapshot(window)).threads.find(
      (thread) => thread.agentAccountId === accountB,
    )!;

    expect(other.id).not.toBe(limited.id);
    expect(other.projectId).toBe(limited.projectId);

    await settledHistory(window, other.id, "completed");
    await window.getByLabel("Message", { exact: true }).fill(
      `fixture:usage-limit=${JSON.stringify({
        phase: "response",
        info: { status: "rejected", rateLimitType: "seven_day" },
      })}`,
    );

    await window.getByRole("button", { name: "Send message", exact: true }).click();
    await settledHistory(window, other.id, "failed");

    expect(await accountStatus(window, accountB)).toMatchObject({
      authentication: "ready",
      authKind: "subscription",
    });

    await openThread(window, limited.id);
    await window.getByLabel("Message", { exact: true }).fill("Repeat marker");
    await window.getByRole("button", { name: "Send message", exact: true }).click();
    const resumed = await settledHistory(window, limited.id, "completed");
    const lastAssistant = resumed.events
      .filter(
        (event): event is Extract<ConversationEvent, { type: "message-start" }> =>
          event.type === "message-start" && event.role === "assistant",
      )
      .at(-1);

    const reply = resumed.events
      .filter(
        (event): event is Extract<ConversationEvent, { type: "message-delta" }> =>
          event.type === "message-delta" && event.messageId === lastAssistant?.messageId,
      )
      .map((event) => event.text)
      .join("");

    expect(reply).toBe(`Native stored marker: ${marker}`);
    expect(resumed.thread.agentAccountId).toBe(accountA);
    expect(resumed.events.filter((event) => event.type === "run-limit")).toEqual(
      failed.events.filter((event) => event.type === "run-limit"),
    );

    await desktop.close();
    await desktop.stopDaemon();
    const restarted = await desktop.launch(environment);
    await openThread(restarted, limited.id);
    const restoredNotice = restarted.getByRole("status", { name: "Usage limit", exact: true });

    await expect(restoredNotice.locator("time")).toHaveAttribute(
      "datetime",
      "2023-11-14T22:13:20.000Z",
    );

    expect(await history(restarted, limited.id)).toEqual(resumed);

    const beforeRestartPrefill = await snapshot(restarted);

    await restoredNotice
      .getByRole("button", { name: "New thread on another account", exact: true })
      .click();

    const restoredSelector = restarted.getByRole("combobox", {
      name: "Agent account",
      exact: true,
    });

    // Native authentication readiness is not a promise that this subscription has quota.
    await expect(restoredSelector).toContainText("Other subscription Claude");
    expect((await snapshot(restarted)).threads).toEqual(beforeRestartPrefill.threads);

    await restoredSelector.click();
    await restarted
      .getByRole("option", { name: "Limited Claude · Claude Code", exact: true })
      .click();

    const draft = `Manual draft ${randomUUID()}`;
    await restarted.getByLabel("Prompt", { exact: true }).fill(draft);
    await restarted.getByText("Account availability", { exact: true }).click();
    await restarted.getByRole("button", { name: "Refresh accounts", exact: true }).click();

    await expect(
      restarted.getByRole("button", { name: "Refresh accounts", exact: true }),
    ).toBeEnabled();

    await expect(restoredSelector).toContainText("Limited Claude");
    await expect(restarted.getByLabel("Prompt", { exact: true })).toHaveValue(draft);
    expect((await snapshot(restarted)).threads).toEqual(beforeRestartPrefill.threads);
  });
});

test("native preparation, warning and delegated limits stay distinct and never offer API billing", async () => {
  test.skip(process.platform === "win32", "The controlled native executable is POSIX-only");
  test.setTimeout(120_000);

  await withDesktop(async (desktop) => {
    const environment = await controlledEnvironment(desktop.directory);
    const window = await desktop.launch(environment);
    const project = await request(window, {
      type: "create-project",
      name: "Distinct native limit phases",
      sources: [],
    });

    if (project.type !== "project-created") throw new Error("Expected actual Project creation");

    const created = await request(window, {
      type: "create-agent-account",
      harnessId: "claude",
      name: "Only subscription Claude",
    });

    if (created.type !== "agent-account-created")
      throw new Error("Expected native profile creation");

    const command = (await accountStatus(window, created.agentAccountId)).loginCommand;

    if (!command) throw new Error("Expected the owned native login command");
    execFileSync("/bin/sh", ["-c", command], { env: { ...process.env, ...environment } });

    expect(await accountStatus(window, created.agentAccountId)).toMatchObject({
      available: true,
      authentication: "ready",
      authKind: "subscription",
    });

    await window.getByRole("link", { name: "Settings", exact: true }).click();
    await window.getByRole("link", { name: "Agent accounts", exact: true }).click();
    await window.getByRole("button", { name: "Refresh accounts", exact: true }).click();
    await window.getByRole("link", { name: "Exit settings", exact: true }).click();

    await window.evaluate(() => {
      location.hash = "/";
    });

    const selector = window.getByRole("combobox", { name: "Agent account", exact: true });
    await selector.click();

    await window.getByRole("option", { name: /^Only subscription Claude\b/ }).click();

    await window.getByLabel("Prompt", { exact: true }).fill(
      `fixture:usage-limit=${JSON.stringify({
        phase: "metadata",
        info: {
          status: "rejected",
          rateLimitType: "seven_day_opus",
          overageStatus: "allowed",
        },
      })}`,
    );

    await window.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window).toHaveURL(/\/threads\/[0-9a-f-]+$/);

    const thread = (await snapshot(window)).threads.find(
      (item) => item.agentAccountId === created.agentAccountId,
    )!;

    await settledHistory(window, thread.id, "failed");

    const preparation = window
      .getByRole("status", { name: "Usage limit", exact: true })
      .filter({ hasText: "Project preparation" });

    await expect(preparation).toContainText("Seven-day Opus usage limit reached");
    await expect(preparation).toContainText("Extra usage: within limit");
    await expect(preparation.locator("time")).toHaveCount(0);
    await expect(
      preparation.getByRole("button", {
        name: "New thread on another account",
        exact: true,
      }),
    ).toBeDisabled();

    await window.getByLabel("Message", { exact: true }).fill(
      `fixture:usage-limit=${JSON.stringify({
        phase: "response",
        failure: false,
        info: { status: "allowed_warning", rateLimitType: "five_hour", resetsAt: 1_700_000_000 },
      })}`,
    );

    await window.getByRole("button", { name: "Send message", exact: true }).click();
    await settledHistory(window, thread.id, "completed");

    const warning = window
      .getByRole("status", { name: "Usage limit", exact: true })
      .filter({ hasText: "approaching its limit" });

    await expect(warning).toContainText("approaching its limit");
    await expect(warning).not.toContainText("limit reached");
    await expect(warning.locator("time")).toHaveAttribute("datetime", "2023-11-14T22:13:20.000Z");
    await expect(
      warning.getByRole("button", {
        name: "New thread on another account",
        exact: true,
      }),
    ).toHaveCount(0);

    await window.getByLabel("Message", { exact: true }).fill(
      `fixture:usage-limit=${JSON.stringify({
        phase: "response",
        info: { status: "rejected", overageResetsAt: 1_700_000_000 },
      })}`,
    );

    await window.getByRole("button", { name: "Send message", exact: true }).click();
    await settledHistory(window, thread.id, "failed");

    const extraReset = window
      .getByRole("status", { name: "Usage limit", exact: true })
      .filter({ hasText: "Claude Code usage limit reached" });

    await expect(extraReset.locator("time")).toBeVisible();
    await expect(extraReset.locator("time")).toHaveAttribute(
      "datetime",
      "2023-11-14T22:13:20.000Z",
    );

    const task = `Check the delegated usage window.\nfixture:usage-limit=${JSON.stringify({
      phase: "delegation",
      info: { status: "rejected", rateLimitType: "seven_day_sonnet" },
    })}`;

    await window
      .getByLabel("Message", { exact: true })
      .fill(`fixture:delegate=${JSON.stringify([{ task, tools: ["Read"] }])}`);

    await window.getByRole("button", { name: "Send message", exact: true }).click();
    await window
      .getByRole("region", { name: "Agent approval", exact: true })
      .getByRole("button", { name: "Allow this request", exact: true })
      .click();

    await settledHistory(window, thread.id, "completed");
    const delegated = window
      .getByRole("status", { name: "Usage limit", exact: true })
      .filter({ hasText: "Delegated task" });

    await expect(delegated).toContainText("Seven-day Sonnet usage limit reached");
    await expect(delegated.locator("time")).toHaveCount(0);
    await expect(
      delegated.getByRole("button", {
        name: "New thread on another account",
        exact: true,
      }),
    ).toBeDisabled();

    const durable = await history(window, thread.id);
    await window.evaluate(() => {
      location.hash = "/";
    });

    await openThread(window, thread.id);

    await expect(preparation).toBeVisible();
    await expect(warning).toBeVisible();
    await expect(delegated).toBeVisible();

    await window.reload();

    await expect(preparation).toBeVisible();
    await expect(warning).toBeVisible();
    await expect(delegated).toBeVisible();
    await expect(extraReset.locator("time")).toBeVisible();
    await expect(extraReset.locator("time")).toHaveAttribute(
      "datetime",
      "2023-11-14T22:13:20.000Z",
    );

    expect(await history(window, thread.id)).toEqual(durable);
  });
});
