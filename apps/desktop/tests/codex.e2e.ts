import { execFile } from "node:child_process";
import { watch } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import type { ConversationEvent } from "@chef/domain";
import { expect, test, type Page } from "@playwright/test";
import { Option, Schema } from "effect";

import { installClaudeFixture } from "./claude-fixture";
import { installCodexFixture } from "./codex-fixture";
import { expectReachableWithoutScrolling, withDesktop } from "./desktop-fixture";

type Desktop = Parameters<Parameters<typeof withDesktop>[0]>[0];

const execute = promisify(execFile);
const secret = "owned-secret-731";
const Errno = Schema.Struct({ code: Schema.String });

const NativeProcesses = Schema.Struct({
  provider: Schema.Number,
  shell: Schema.Number,
  command: Schema.Number,
  descendant: Schema.Number,
});

async function scenario(directory: string, name: string, gated = false) {
  await writeFile(
    path.join(directory, "selected-scenario.json"),
    JSON.stringify({ scenario: name, gated }),
  );
}

async function ownedFile(file: string): Promise<string> {
  const result = Promise.withResolvers<string>();
  let finished = false;
  const deadline = AbortSignal.timeout(15000);
  const watcher = watch(path.dirname(file), () => void check());

  function settle(error?: Error, content?: string) {
    if (finished) return;
    finished = true;
    watcher.close();
    deadline.removeEventListener("abort", expire);

    if (error) result.reject(error);
    else result.resolve(content!);
  }

  function expire() {
    settle(new Error("Owned native provider did not reach its consumer gate."));
  }

  async function check() {
    try {
      settle(undefined, await readFile(file, "utf8"));
    } catch (error) {
      const parsed = Schema.decodeUnknownOption(Errno)(error);

      if (!Option.isSome(parsed) || parsed.value.code !== "ENOENT")
        settle(new Error("Cannot read owned native provider state."));
    }
  }

  deadline.addEventListener("abort", expire, { once: true });
  void check();

  return result.promise;
}

async function replay(window: Page, threadId: string) {
  return window.evaluate(async (id) => {
    const first = await globalThis.window.chef.request({
      type: "conversation",
      threadId: id,
      after: 0,
    });

    if (first.type !== "conversation-state") throw new Error("Expected native conversation state.");
    const events = [...first.events];
    let cursor = first.cursor;

    while (cursor < first.watermark) {
      const next = await globalThis.window.chef.request({
        type: "conversation",
        threadId: id,
        after: cursor,
      });

      if (next.type !== "conversation-state") throw new Error("Expected next conversation page.");
      events.push(...next.events.filter((event) => event.sequence <= first.watermark));
      cursor = next.cursor;
    }

    return { thread: first.thread, events, cursor, watermark: first.watermark };
  }, threadId);
}

function text(events: readonly ConversationEvent[], runId: string) {
  const messages = new Set(
    events
      .filter(
        (event): event is Extract<ConversationEvent, { type: "message-start" }> =>
          event.type === "message-start" && event.runId === runId && event.role === "assistant",
      )
      .map((event) => event.messageId),
  );

  return events
    .filter(
      (event): event is Extract<ConversationEvent, { type: "message-delta" }> =>
        event.type === "message-delta" && event.runId === runId && messages.has(event.messageId),
    )
    .map((event) => event.text)
    .join("");
}

async function settled(window: Page, threadId: string, after = 0, status = "completed") {
  let result = await replay(window, threadId);

  await expect
    .poll(async () => {
      result = await replay(window, threadId);

      return result.events.some(
        (event) => event.sequence > after && event.type === "run-status" && event.status === status,
      );
    })
    .toBe(true);

  return result;
}

async function openCodex(desktop: Desktop, name: string, gated = false) {
  const native = await installCodexFixture(desktop.directory);
  const claude = await installClaudeFixture(desktop.directory);
  await writeFile(
    path.join(desktop.directory, "metadata-plan.json"),
    JSON.stringify({ name: "Audit native Codex", repositories: [] }),
  );

  await scenario(desktop.directory, name, gated);
  const environment = {
    PATH: `${claude.binDirectory}${path.delimiter}${native.binDirectory}${path.delimiter}/usr/bin${path.delimiter}/bin`,
    HOME: native.home,
    CODEX_HOME: native.profile,
    TMPDIR: native.temporaryDirectory,
    CHEF_NODE_EXECUTABLE: process.execPath,
    CHEF_CODEX_FIXTURE_ROOT: desktop.directory,
  };

  // This executable connects only its owned synthetic native profile; it is not OAuth.
  await execute(native.executable, ["login"], { env: environment, cwd: desktop.directory });
  const window = await desktop.launch(environment);
  const created = await window.evaluate(() =>
    globalThis.window.chef.request({
      type: "create-project",
      name: "Native Codex Project",
      sources: [],
    }),
  );

  if (created.type !== "project-created") throw new Error("Expected owned Project.");
  await window.getByRole("link", { name: "New thread", exact: true }).click();
  await window.getByRole("combobox", { name: "Agent account", exact: true }).click();
  await window.getByRole("option", { name: /^Codex/ }).click();
  await window
    .getByLabel("Prompt", { exact: true })
    .fill("Inspect this Project using the selected native account.");

  await window.getByRole("button", { name: "Start conversation", exact: true }).click();
  let threadId = "";

  await expect
    .poll(async () => {
      const snapshot = await window.evaluate(() =>
        globalThis.window.chef.request({ type: "snapshot" }),
      );

      if (snapshot.type !== "snapshot") throw new Error("Expected snapshot.");
      const thread = snapshot.snapshot.threads.find(
        (item) => item.projectId === created.projectId && item.harnessId === "codex",
      );

      threadId = thread?.id ?? "";

      return !!thread;
    })
    .toBe(true);

  return { window, environment, threadId };
}

async function send(window: Page, directory: string, name: string, prompt: string) {
  await scenario(directory, name);
  const editor = window.getByLabel("Message", { exact: true });

  await expect(editor).toBeEnabled();

  await editor.fill(prompt);
  await editor.press("Enter");
}

const proof = (name: string) =>
  path.join(process.env.CHEF_CODEX_PROOF_DIR ?? test.info().outputDir, name);

test("native default Codex keeps its durable session through approvals, restart, incompatibility and actual process-tree Stop", async () => {
  test.skip(process.platform === "win32", "Owned external CLI fixture uses POSIX executables.");
  test.setTimeout(180000);
  await withDesktop(async (desktop) => {
    let bodyFailed = false;
    let cleanupFailure = Option.none<Error>();
    let window: Page | undefined;

    try {
      const opened = await openCodex(desktop, "remember");
      window = opened.window;
      const { threadId, environment } = opened;
      const remembered = await settled(window, threadId);
      const firstRun = remembered.events.find((event) => event.type === "run-status")!.runId;
      const marker = /Stored marker: (native-[a-f0-9-]{36})/u.exec(
        text(remembered.events, firstRun),
      )?.[1];

      if (!marker) throw new Error("Native producer did not save its own session marker.");

      await expect(window.getByText(`Stored marker: ${marker}`, { exact: true })).toBeVisible();

      await desktop.screenshot(proof("codex-native-default-thread.png"));
      await desktop.close();
      await desktop.stopDaemon();
      window = await desktop.launch(environment);
      await window.getByRole("link", { name: "Audit native Codex", exact: true }).click();

      expect(await replay(window, threadId)).toEqual(remembered);

      await send(
        window,
        desktop.directory,
        "recall",
        "Recall the marker from this native session.",
      );

      let current = await settled(window, threadId, remembered.watermark);

      await expect(
        window.getByText(`Recalled marker: ${marker}`, { exact: true }).last(),
      ).toBeVisible();

      expect(current.thread).toEqual(remembered.thread);

      const approval = window.getByRole("region", { name: "Agent approval", exact: true });

      for (const decision of ["deny", "allow"] as const) {
        const before = current.watermark;
        await send(window, desktop.directory, "write", "Review the proposed native file change.");
        const action = approval.getByRole("button", {
          name: decision === "allow" ? "Allow this request" : "Deny request",
          exact: true,
        });

        await expect(action).toBeVisible();

        await desktop.resize(720, 600, 2);
        await action.focus();
        await expectReachableWithoutScrolling(action);
        await desktop.screenshot(proof(`codex-native-file-${decision}-200-percent.png`));
        await action.press("Enter");
        current = await settled(window, threadId, before);
        const outcome = readFile(path.join(desktop.directory, "writes", "approved.txt"), "utf8");

        if (decision === "deny") await expect(outcome).rejects.toMatchObject({ code: "ENOENT" });
        else expect(await outcome).toBe("Approved native write.\n");

        await desktop.resize(1280, 900);
      }

      const preserved = current;
      await send(
        window,
        desktop.directory,
        "incompatible",
        "Continue without replacing this Thread.",
      );

      const failed = await settled(window, threadId, preserved.watermark, "failed");

      expect(failed.thread).toEqual(preserved.thread);
      expect(failed.events.filter((event) => event.sequence <= preserved.watermark)).toEqual(
        preserved.events,
      );

      await send(window, desktop.directory, "recall", "Recover the original native conversation.");
      current = await settled(window, threadId, failed.watermark);

      await expect(
        window.getByText(`Recalled marker: ${marker}`, { exact: true }).last(),
      ).toBeVisible();

      const beforeStop = current.watermark;
      await send(
        window,
        desktop.directory,
        "command",
        "Run the owned external process until I stop it.",
      );

      await approval.getByRole("button", { name: "Allow this request", exact: true }).click();
      const pids = Schema.decodeUnknownSync(Schema.parseJson(NativeProcesses))(
        await ownedFile(path.join(desktop.directory, "observations", "command-ready.json")),
      );

      const stop = window.getByRole("button", { name: "Stop response", exact: true });
      await expectReachableWithoutScrolling(stop);
      await stop.click();
      const stopped = await settled(window, threadId, beforeStop, "cancelled");

      for (const pid of Object.values(pids))
        await expect
          .poll(() => {
            try {
              process.kill(pid, 0);

              return false;
            } catch (error) {
              const decoded = Schema.decodeUnknownOption(Errno)(error);

              if (Option.isSome(decoded) && decoded.value.code === "ESRCH") return true;
              throw error;
            }
          })
          .toBe(true);

      expect(stopped.thread).toEqual(remembered.thread);

      await window.reload();

      expect(await replay(window, threadId)).toEqual(stopped);

      await desktop.screenshot(proof("codex-native-stopped-replay.png"));
    } catch (error) {
      bodyFailed = true;

      throw error;
    } finally {
      for (const gate of [
        "text-finish",
        "activity-finish",
        "command-finish",
        "command-exit",
        "descendant-exit",
        "withdraw",
        "withdrawal-finish",
      ]) {
        try {
          await writeFile(path.join(desktop.directory, "gates", gate), "released\n");
        } catch (error) {
          const parsed = Schema.decodeUnknownOption(Errno)(error);

          if (Option.isSome(parsed) && parsed.value.code === "ENOENT") continue;
          cleanupFailure = Option.some(new Error("Owned native gate release failed."));

          if (bodyFailed)
            console.warn(
              "Owned native gate release failed; preserving the original journey failure.",
            );
        }
      }
    }

    if (Option.isSome(cleanupFailure)) throw cleanupFailure.value;
  });
});

test("native question IDs distinguish identical labels while password answers authorize an owned effect without public or durable disclosure", async () => {
  test.skip(process.platform === "win32", "Owned external CLI fixture uses POSIX executables.");
  test.setTimeout(120000);
  await withDesktop(async (desktop) => {
    const { window, threadId } = await openCodex(desktop, "questions");
    const approval = window.getByRole("region", { name: "Agent approval", exact: true });
    const groups = approval.getByRole("group", { name: "Which value?", exact: true });

    await expect(groups).toHaveCount(2);

    await groups.first().getByLabel("blue", { exact: true }).check();
    const password = groups.nth(1).getByLabel("Other answer", { exact: true });

    await expect(password).toHaveAttribute("type", "password");

    await password.fill(secret);
    const answers = approval.getByRole("button", { name: "Send answers", exact: true });
    await desktop.resize(720, 600, 2);
    await answers.focus();
    await expectReachableWithoutScrolling(answers);
    await desktop.screenshot(proof("codex-native-secret-question-200-percent.png"));
    await answers.press("Enter");
    const completed = await settled(window, threadId);

    expect(
      await readFile(path.join(desktop.directory, "writes", "question-authorized.txt"), "utf8"),
    ).toBe("Blue route authorized.\n");

    expect(JSON.stringify(completed)).not.toContain(secret);
    await expect(approval).toHaveCount(0);
    await expect(window.locator("body")).not.toContainText(secret);

    await window.reload();

    expect(await replay(window, threadId)).toEqual(completed);
    await expect(approval).toHaveCount(0);
    await expect(window.locator("body")).not.toContainText(secret);
  });
});
