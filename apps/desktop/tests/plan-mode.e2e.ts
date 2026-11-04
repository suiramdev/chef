import { execFileSync } from "node:child_process";
import { readFile, symlink } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Option, Schema } from "effect";
import type { Page } from "playwright";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function planModeOf(window: Page, projectId: string) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected snapshot");
  return reply.snapshot.missions.find((mission) => mission.projectId === projectId)?.planMode;
}

const LogRecord = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("spawn"),
    pid: Schema.Number,
    arguments: Schema.Array(Schema.String),
  }),
  Schema.Struct({ kind: Schema.Literal("prompt"), pid: Schema.Number, prompt: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal("approval"),
    answer: Schema.Struct({
      behavior: Schema.String,
      message: Schema.optional(Schema.String),
      updatedPermissions: Schema.optional(Schema.Unknown),
    }),
  }),
]);

const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(LogRecord));

async function records(logFile: string) {
  return (await readFile(logFile, "utf8"))
    .split("\n")
    .flatMap((line) => Option.toArray(decodeRecord(line)));
}

test("plan mode asks to approve the plan even in auto mode, leaves plan mode once approved, and keeps planning when sent back", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));
    const window = await desktop.launch({
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    });

    await window.emulateMedia({ reducedMotion: "reduce" });
    const created = await request(window, { type: "create-project", name: "Plans", sources: [] });

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });
    const harness = form.getByRole("button", { name: /^Model: / });

    await expect(harness).toHaveAccessibleName(/^Model: Claude/);

    await harness.click();
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
    await picker.getByRole("button", { name: /^Claude/ }).click();
    await picker.getByRole("option", { name: "Default (Fixture Opus)", exact: true }).click();

    await expect(
      form.getByRole("button", { name: "Approval mode: Auto", exact: true }),
    ).toBeVisible();

    const newPlan = form.getByRole("button", { name: "Plan mode", exact: true });

    await expect(newPlan).toHaveAttribute("aria-pressed", "false");

    await newPlan.focus();
    await newPlan.press("Enter");

    await expect(newPlan).toHaveAttribute("aria-pressed", "true");

    await form.getByLabel("Prompt", { exact: true }).fill("fixture:plan");
    await form.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });
    const messages = window.getByRole("article", { name: "claude message", exact: true });
    const chat = window.getByRole("form", { name: "Send message", exact: true });
    const missionPlan = chat.getByRole("button", { name: "Plan mode", exact: true });

    await expect(approval.getByRole("heading", { name: "Review the plan" })).toBeVisible({
      timeout: 20_000,
    });

    await expect(
      approval.getByRole("region", { name: "Proposed plan", exact: true }),
    ).toContainText("Restock the flour.");

    await expect(missionPlan).toHaveAttribute("aria-pressed", "true");
    expect(await planModeOf(window, created.projectId)).toBe(true);

    const planned = await records(fixture.logFile);
    const [runPid] = planned.flatMap((item) =>
      item.kind === "prompt" && item.prompt.endsWith("fixture:plan") ? [item.pid] : [],
    );

    const launched = planned.flatMap((item) =>
      item.kind === "spawn" && item.pid === runPid ? [item.arguments.join(" ")] : [],
    );

    expect(launched).toEqual([expect.stringContaining("--permission-mode plan")]);

    await approval.getByRole("button", { name: "Approve plan", exact: true }).click();

    await expect(approval).toHaveCount(0);
    await expect(messages.last()).toContainText("Fixture approval allowed.");
    await expect(missionPlan).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => planModeOf(window, created.projectId)).toBe(false);

    const answers = async () =>
      (await records(fixture.logFile)).flatMap((item) =>
        item.kind === "approval" ? [item.answer] : [],
      );

    expect(await answers()).toEqual([
      expect.objectContaining({
        behavior: "allow",
        updatedPermissions: [{ type: "setMode", mode: "default", destination: "session" }],
      }),
    ]);

    await missionPlan.click();

    await expect(missionPlan).toHaveAttribute("aria-pressed", "true");

    await chat.getByLabel("Message", { exact: true }).fill("fixture:plan");
    await chat.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(approval.getByRole("heading", { name: "Review the plan" })).toBeVisible({
      timeout: 20_000,
    });

    await approval.getByRole("button", { name: "Keep planning", exact: true }).click();

    await expect(approval).toHaveCount(0);
    await expect(messages.last()).toContainText("Fixture approval denied.");
    await expect(missionPlan).toHaveAttribute("aria-pressed", "true");
    expect(await planModeOf(window, created.projectId)).toBe(true);
    expect((await answers())[1]).toEqual(
      expect.objectContaining({
        behavior: "deny",
        message: expect.stringContaining("keep planning"),
      }),
    );
  });
});
