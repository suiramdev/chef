import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import { ConversationEvent, ThreadLayout } from "@chef/domain";
import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Schema } from "effect";
import type { Page } from "playwright";

import { installClaudeFixture } from "./claude-fixture";
import { expectReachableWithoutScrolling, withDesktop } from "./desktop-fixture";

const LegacySeed = Schema.Struct({
  claudeThreadId: Schema.UUID,
  terminalThreadId: Schema.UUID,
  nativeSessionId: Schema.UUID,
  cwd: Schema.String,
  historyPrompt: Schema.String,
  historyReply: Schema.String,
  marker: Schema.String,
  events: Schema.Array(ConversationEvent),
  layout: ThreadLayout,
});

const NativeSessions = Schema.Array(
  Schema.Struct({ threadId: Schema.UUID, sessionId: Schema.String, cwd: Schema.String }),
);

const MissingFile = Schema.Struct({ code: Schema.Literal("ENOENT") });

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected authoritative snapshot");
  return reply.snapshot;
}

async function accountStatus(window: Page, id: string) {
  const reply = await request(window, { type: "agent-account-status", agentAccountId: id });

  if (reply.type !== "agent-account-status") throw new Error("Expected native account status");
  return reply.status;
}

async function settledHistory(
  window: Page,
  threadId: string,
  status: "completed" | "failed" = "completed",
) {
  async function read() {
    const reply = await request(window, { type: "conversation", threadId, after: 0 });

    if (reply.type !== "conversation-state")
      throw new Error("Expected durable conversation history");

    return reply;
  }

  await expect
    .poll(
      async () =>
        (await read()).events.filter((event) => event.type === "run-status").at(-1)?.status,
    )
    .toBe(status);

  return read();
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
    fixture,
    environment: {
      ...inheritedSources,
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
      CHEF_FIXTURE_NATIVE_STATE_DIR: path.join(directory, "controlled-native-state"),
    },
  };
}

async function openThread(window: Page, id: string) {
  await window.evaluate((threadId) => {
    location.hash = `/threads/${threadId}`;
  }, id);
}

async function closeChat(window: Page) {
  await window.getByRole("button", { name: "Pane actions for Chat", exact: true }).click();
  await window
    .getByRole("menu", { name: "Pane actions for Chat", exact: true })
    .getByRole("menuitem", { name: "Close pane", exact: true })
    .click();

  await expect(window.getByRole("region", { name: "Chat pane", exact: true })).toHaveCount(0);
}

test("copied native login connects only its default profile, then account selection starts a Thread with a durable header link", async () => {
  test.skip(
    process.platform === "win32",
    "Controlled native Claude transport uses POSIX executable",
  );

  await withDesktop(async (desktop) => {
    const { fixture, environment } = await controlledEnvironment(desktop.directory);
    const executable = path.join(fixture.binDirectory, "claude");
    const profile = {
      CLAUDE_CONFIG_DIR: undefined,
      ANTHROPIC_CONFIG_DIR: "",
      CLAUDE_SECURESTORAGE_CONFIG_DIR: path.join(desktop.directory, "native profile's storage"),
    };

    const otherProfile = {
      CLAUDE_CONFIG_DIR: path.join(desktop.directory, "other-claude"),
      ANTHROPIC_CONFIG_DIR: path.join(desktop.directory, "other-anthropic"),
      CLAUDE_SECURESTORAGE_CONFIG_DIR: path.join(desktop.directory, "other-storage"),
    };

    const nativeEnvironment = { ...environment, HOME: desktop.directory };

    for (const selectors of [profile, otherProfile])
      execFileSync(executable, ["--fixture-disconnect"], {
        env: { ...nativeEnvironment, ...selectors },
        encoding: "utf8",
      });

    const window = await desktop.launch({ ...environment, ...profile });
    const initial = await snapshot(window);

    expect(initial.agentAccounts).toHaveLength(2);

    const claude = initial.agentAccounts.find((account) => account.harnessId === "claude")!;
    const codex = initial.agentAccounts.find((account) => account.harnessId === "codex")!;

    expect(claude.configDirectory).toBeNull();
    expect(codex.configDirectory).toBeNull();
    expect(await accountStatus(window, claude.id)).toMatchObject({
      available: true,
      authentication: "required",
    });

    const created = await request(window, {
      type: "create-project",
      name: "Accounts",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected real Project");
    await window.getByRole("link", { name: "New thread", exact: true }).click();
    const selector = window.getByRole("combobox", { name: "Agent account", exact: true });

    await expect(selector).toBeEnabled();
    await expect(selector).toContainText(`${claude.name} · Claude Code`);

    await selector.click();

    await expect(window.getByRole("option", { name: new RegExp(codex.name) })).toBeDisabled();

    await window.keyboard.press("Escape");

    await expect(selector).toContainText(claude.name);

    // A historical harness-only payload must not reserve a Thread.
    const rejected = await window.evaluate(async (projectId) => {
      try {
        return await globalThis.window.chef.request({
          type: "start-conversation",
          projectId,
          // @ts-expect-error Deliberately invalid historical payload exercises native request rejection.
          harnessId: "claude",
          mode: "worktree",
          prompt: "Historical payload",
          repositoryIds: [],
        });
      } catch {
        return null;
      }
    }, created.projectId);

    expect(rejected === null || rejected.type === "error").toBe(true);

    await window.getByLabel("Prompt", { exact: true }).fill("fixture:no-repositories");
    await window.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window.getByRole("alert")).toBeVisible();
    await expect(window.getByLabel("Prompt", { exact: true })).toHaveValue(
      "fixture:no-repositories",
    );

    expect((await snapshot(window)).threads).toEqual([]);

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    const login = window.getByRole("textbox", {
      name: `Login command for ${claude.name}`,
      exact: true,
    });

    await expect(login).toHaveAttribute("readonly", "");

    await login.focus();

    await expect(login).toBeFocused();

    const selectedCommand = await login.evaluate((element: HTMLInputElement) =>
      element.value.slice(element.selectionStart ?? 0, element.selectionEnd ?? 0),
    );

    expect(selectedCommand).toBe(await login.inputValue());

    // Only the owned controlled CLI is invoked: its login changes persistent synthetic
    // connection state, with no OAuth. A differently configured caller must connect A,
    // not B; absent, empty and quoted selectors matter to that actual state namespace.
    execFileSync("/bin/sh", ["-c", selectedCommand], {
      env: { ...nativeEnvironment, ...otherProfile },
      encoding: "utf8",
      timeout: 10_000,
    });

    expect(
      JSON.parse(
        execFileSync(executable, ["auth", "status"], {
          env: { ...nativeEnvironment, ...otherProfile },
          encoding: "utf8",
        }),
      ),
    ).toMatchObject({ loggedIn: false });

    await window.getByRole("button", { name: "Refresh accounts", exact: true }).click();

    expect(await accountStatus(window, claude.id)).toMatchObject({
      available: true,
      authentication: "ready",
      authKind: "subscription",
    });

    await window.getByRole("link", { name: "Exit settings", exact: true }).focus();
    await window.keyboard.press("Enter");

    await expect(selector).toContainText(claude.name);

    await window.getByLabel("Prompt", { exact: true }).fill("fixture:no-repositories");
    await window.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }),
    ).toContainText("Fixture streamed reply.");

    const thread = (await snapshot(window)).threads[0]!;
    await settledHistory(window, thread.id);

    expect(thread.agentAccountId).toBe(claude.id);
    expect(thread.harnessId).toBe("claude");

    const accountLink = window.getByRole("link", {
      name: `Agent account: ${claude.name} · Claude Code`,
      exact: true,
    });

    await closeChat(window);

    await expect(accountLink).toBeVisible();

    const threadRoute = await window.evaluate(() => location.hash);
    await accountLink.click();

    await expect(
      window.getByRole("heading", { name: "Agent accounts", exact: true }),
    ).toBeVisible();

    await window.getByRole("link", { name: "Exit settings", exact: true }).click();

    for (const theme of ["Light", "Dark"]) {
      await desktop.resize(1280, 900);
      await window.getByRole("link", { name: "Settings", exact: true }).click();
      await window.getByRole("link", { name: "Appearance", exact: true }).click();
      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name: theme, exact: true })
        .click();

      await window.getByRole("link", { name: "Agent accounts", exact: true }).click();
      await desktop.resize(1280, 900, 2);
      const refresh = window.getByRole("button", { name: "Refresh accounts", exact: true });
      await refresh.focus();
      await expectReachableWithoutScrolling(refresh);
      await desktop.screenshot(
        test.info().outputPath(`agent-accounts-status-${theme.toLowerCase()}-200-percent.png`),
      );

      await login.scrollIntoViewIfNeeded();

      await expect(login).toBeInViewport();

      await desktop.screenshot(
        test.info().outputPath(`agent-accounts-settings-${theme.toLowerCase()}-200-percent.png`),
      );

      await window.evaluate((route) => {
        location.hash = route;
      }, threadRoute);

      await expectReachableWithoutScrolling(accountLink);

      await desktop.screenshot(
        test
          .info()
          .outputPath(`default-account-header-chat-closed-${theme.toLowerCase()}-200-percent.png`),
      );
    }

    await accountLink.focus();

    await expect(accountLink).toBeFocused();

    await window.keyboard.press("Enter");

    await expect(
      window.getByRole("heading", { name: "Agent accounts", exact: true }),
    ).toBeVisible();

    expect(await accountStatus(window, codex.id)).toMatchObject({ available: false });
  });
});

test("migrated Claude Thread recalls old native memory only in its original profile, session and cwd across reopen", async () => {
  test.skip(
    process.platform === "win32",
    "Controlled native Claude transport uses POSIX executable",
  );

  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const { fixture, environment } = await controlledEnvironment(desktop.directory);
    const executable = path.join(fixture.binDirectory, "claude");
    const profile = {
      CLAUDE_CONFIG_DIR: path.join(desktop.directory, "legacy profile's claude"),
      ANTHROPIC_CONFIG_DIR: undefined,
      CLAUDE_SECURESTORAGE_CONFIG_DIR: "",
    };

    const otherProfile = {
      CLAUDE_CONFIG_DIR: path.join(desktop.directory, "different-native-profile"),
      ANTHROPIC_CONFIG_DIR: undefined,
      CLAUDE_SECURESTORAGE_CONFIG_DIR: "",
    };

    const entrypoint = path.resolve(process.cwd(), "../daemon/tests/fixtures/agent-accounts.ts");
    execFileSync(
      "bun",
      [
        "build",
        entrypoint,
        "--target=node",
        "--format=esm",
        `--outfile=${path.join(desktop.directory, "seed-agent-accounts.mjs")}`,
        "--external",
        "better-sqlite3",
      ],
      { encoding: "utf8" },
    );

    await symlink(
      path.resolve(process.cwd(), "../../node_modules"),
      path.join(desktop.directory, "node_modules"),
      "dir",
    );

    const seeded = Schema.decodeUnknownSync(Schema.parseJson(LegacySeed))(
      execFileSync(
        process.execPath,
        [
          path.join(desktop.directory, "seed-agent-accounts.mjs"),
          "--seed",
          path.join(desktop.dataDirectory, "chef.sqlite"),
          path.join(desktop.directory, "legacy-workspace"),
        ],
        { encoding: "utf8" },
      ),
    );

    // Old memory is seeded into a native session, not copied into the continuation prompt.
    execFileSync(
      executable,
      ["--fixture-seed-session", seeded.nativeSessionId, seeded.cwd, seeded.marker],
      {
        env: { ...environment, HOME: desktop.directory, ...profile },
        encoding: "utf8",
      },
    );

    execFileSync(
      executable,
      [
        "--fixture-seed-session",
        "00000000-0000-4000-8000-000000000047",
        seeded.cwd,
        "Different profile memory",
      ],
      {
        env: { ...environment, HOME: desktop.directory, ...otherProfile },
        encoding: "utf8",
      },
    );

    let window = await desktop.launch({ ...environment, ...profile });
    const migrated = await snapshot(window);
    const claude = migrated.agentAccounts.find((account) => account.harnessId === "claude")!;
    const legacy = migrated.threads.find((thread) => thread.id === seeded.claudeThreadId)!;

    expect(legacy.agentAccountId).toBe(claude.id);
    expect(legacy.layout).toEqual(seeded.layout);
    expect(legacy.workspaces).toContainEqual(
      expect.objectContaining({ workspacePath: seeded.cwd }),
    );

    expect(
      migrated.threads.find((thread) => thread.id === seeded.terminalThreadId)?.agentAccountId,
    ).toBeNull();

    const history = await request(window, { type: "conversation", threadId: legacy.id, after: 0 });

    if (history.type !== "conversation-state") throw new Error("Expected migrated durable history");

    expect(history.events).toEqual(seeded.events);

    await openThread(window, legacy.id);

    await expect(
      window.getByRole("link", {
        name: `Agent account: ${claude.name} · Claude Code`,
        exact: true,
      }),
    ).toBeVisible();

    await expect(window.getByRole("article", { name: "You message", exact: true })).toContainText(
      seeded.historyPrompt,
    );

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }),
    ).toContainText(seeded.historyReply);

    async function recall(currentWindow: Page) {
      const messages = currentWindow.getByRole("article", { name: "claude message", exact: true });
      const previous = await request(currentWindow, {
        type: "conversation",
        threadId: legacy.id,
        after: 0,
      });

      if (previous.type !== "conversation-state")
        throw new Error("Expected durable transcript baseline");

      const previousCount = new Set(
        previous.events
          .filter(
            (event): event is Extract<ConversationEvent, { type: "message-start" }> =>
              event.type === "message-start" && event.role === "assistant",
          )
          .map((event) => event.messageId),
      ).size;

      await expect(messages).toHaveCount(previousCount);

      const reply = await request(currentWindow, {
        type: "send-message",
        threadId: legacy.id,
        prompt: "Repeat marker",
        repositoryIds: [],
      });

      expect(reply.type).toBe("conversation-ack");

      const completed = await settledHistory(currentWindow, legacy.id);

      await expect(messages).toHaveCount(previousCount + 1);
      await expect(messages.last()).toContainText(seeded.marker);

      return completed;
    }

    const resumed = await recall(window);

    expect(resumed.events.slice(0, history.events.length)).toEqual(history.events);

    await openThread(window, seeded.terminalThreadId);

    await expect(window.getByRole("link", { name: /^Agent account:/ })).toHaveCount(0);

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch({ ...environment, ...profile });
    const reopened = await snapshot(window);

    expect(reopened.agentAccounts).toEqual(migrated.agentAccounts);
    expect(reopened.threads.find((thread) => thread.id === legacy.id)).toMatchObject({
      id: legacy.id,
      agentAccountId: claude.id,
    });

    const replay = await request(window, { type: "conversation", threadId: legacy.id, after: 0 });

    if (replay.type !== "conversation-state") throw new Error("Expected durable conversation");

    expect(replay.thread).toEqual(resumed.thread);
    expect(replay.events).toEqual(resumed.events);
    expect(replay.cursor).toBe(resumed.cursor);
    expect(replay.watermark).toBe(resumed.watermark);

    await openThread(window, legacy.id);
    await recall(window);

    // B is connected, but cannot silently replace A's native conversation.
    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch({ ...environment, ...otherProfile });

    expect(await accountStatus(window, claude.id)).toMatchObject({ authentication: "ready" });

    await openThread(window, legacy.id);

    expect(
      (
        await request(window, {
          type: "send-message",
          threadId: legacy.id,
          prompt: "Repeat marker",
          repositoryIds: [],
        })
      ).type,
    ).toBe("conversation-ack");

    const failed = await settledHistory(window, legacy.id, "failed");

    await expect(window.getByRole("alert")).toBeVisible();
    expect(
      (await snapshot(window)).threads.find((thread) => thread.id === legacy.id)?.agentAccountId,
    ).toBe(claude.id);

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch({ ...environment, ...profile });
    await openThread(window, legacy.id);
    const recovered = await recall(window);

    expect(recovered.events.slice(0, failed.events.length)).toEqual(failed.events);
  });
});

test("native probe failure stays unverified and installed sign-in recovery preserves the selected account", async () => {
  test.skip(
    process.platform === "win32",
    "Controlled native Claude transport uses POSIX executable",
  );

  await withDesktop(async (desktop) => {
    const { environment } = await controlledEnvironment(desktop.directory);
    const authFile = path.join(desktop.directory, "controlled-auth-status.json");
    await writeFile(authFile, "not-json");
    const window = await desktop.launch({
      ...environment,
      CHEF_FIXTURE_AUTH_FILE: authFile,
      ANTHROPIC_API_KEY: "synthetic-controlled-key-not-a-credential",
    });

    const initial = await snapshot(window);
    const claude = initial.agentAccounts.find((account) => account.harnessId === "claude")!;
    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    const login = window.getByRole("textbox", {
      name: `Login command for ${claude.name}`,
      exact: true,
    });

    await expect(login).toBeVisible();
    expect(await accountStatus(window, claude.id)).toMatchObject({
      available: true,
      authentication: "unknown",
      authKind: "api-key",
      identity: null,
    });

    await expect(window.getByText(/Native authentication unverified/)).toBeVisible();

    // A failed native command must not become ready just because an environment key exists.
    await unlink(authFile);
    await window.getByRole("button", { name: "Refresh accounts", exact: true }).click();

    expect(await accountStatus(window, claude.id)).toMatchObject({
      authentication: "unknown",
      authKind: "api-key",
      identity: null,
    });

    await expect(window.getByText(/Native authentication unverified/)).toBeVisible();

    await writeFile(authFile, JSON.stringify({ loggedIn: false }));
    await window.getByRole("button", { name: "Refresh accounts", exact: true }).click();

    await expect(window.getByText(/Native authentication required/)).toBeVisible();

    const created = await request(window, {
      type: "create-project",
      name: "Recovery",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected recovery Project");
    await window.getByRole("link", { name: "Exit settings", exact: true }).focus();
    await window.keyboard.press("Enter");
    const selector = window.getByRole("combobox", { name: "Agent account", exact: true });

    await expect(selector).toBeEnabled();
    await expect(selector).toContainText(claude.name);

    await window.getByLabel("Prompt", { exact: true }).fill("Keep this draft while signing in");
    await window.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window.getByRole("alert")).toBeVisible();
    expect((await snapshot(window)).threads).toEqual([]);
    await expect(window.getByLabel("Prompt", { exact: true })).toHaveValue(
      "Keep this draft while signing in",
    );

    await writeFile(
      authFile,
      JSON.stringify({
        loggedIn: true,
        authMethod: "claude.ai",
        email: "controlled@example.invalid",
      }),
    );

    await window.getByRole("button", { name: "Refresh accounts", exact: true }).click();

    expect(await accountStatus(window, claude.id)).toMatchObject({
      authentication: "ready",
      authKind: "api-key",
      identity: null,
    });

    await expect(selector).toContainText(claude.name);
    await expect(window.getByText(/API billing applies/).first()).toBeVisible();
    await expect(window.getByLabel("Prompt", { exact: true })).toHaveValue(
      "Keep this draft while signing in",
    );

    expect((await snapshot(window)).threads).toEqual([]);
  });
});

test("a ready default Claude account starts while another native account probe is still gated", async () => {
  test.skip(process.platform === "win32", "Controlled native executable uses POSIX");
  await withDesktop(async (desktop) => {
    const { fixture, environment } = await controlledEnvironment(desktop.directory);
    await copyFile(
      path.join(fixture.binDirectory, "claude"),
      path.join(fixture.binDirectory, "codex"),
    );

    let window = await desktop.launch(environment);
    const created = await request(window, {
      type: "create-project",
      name: "Independent probes",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected persisted Project");
    await desktop.close();
    await desktop.stopDaemon();
    const gate = path.join(desktop.directory, "other-account-probe");
    window = await desktop.launch({ ...environment, CHEF_FIXTURE_CODEX_GATE: gate });

    try {
      let probePid = 0;

      await expect
        .poll(async () => {
          try {
            probePid = Number(await readFile(`${gate}.waiting`, "utf8"));

            return probePid;
          } catch (cause) {
            if (!Schema.is(MissingFile)(cause)) throw cause;

            return 0;
          }
        })
        .toBeGreaterThan(0);

      const claude = (await snapshot(window)).agentAccounts.find(
        (account) => account.harnessId === "claude",
      )!;

      const selector = window.getByRole("combobox", { name: "Agent account", exact: true });

      await expect(selector).toBeEnabled();
      await expect(selector).toContainText(claude.name);

      process.kill(probePid, 0);
      await window.getByLabel("Prompt", { exact: true }).fill("fixture:no-repositories");
      await window.getByRole("button", { name: "Start conversation", exact: true }).click();

      await expect
        .poll(async () => (await snapshot(window)).threads[0]?.agentAccountId)
        .toBe(claude.id);

      const started = (await snapshot(window)).threads[0]!;

      await expect(
        window.getByRole("article", { name: "claude message", exact: true }),
      ).toContainText("Fixture streamed reply.");

      await settledHistory(window, started.id);
      // Preparation and the actual response complete while the unrelated CLI remains gated.
      process.kill(probePid, 0);
      await writeFile(gate, "");
    } finally {
      // Release owned CLI watchers before withDesktop stops the daemon, even on failure.
      await writeFile(gate, "");
    }
  });
});

test("keyboard-managed private Claude accounts retain concurrent native sessions across a daemon restart", async () => {
  test.skip(process.platform === "win32", "Controlled native Claude transport uses POSIX");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const { fixture, environment } = await controlledEnvironment(desktop.directory);
    const inheritedAnthropic = path.join(desktop.directory, "inherited-anthropic");
    await mkdir(inheritedAnthropic);
    const federationProfile = {
      active_profile: "fixture-profile",
      profiles: {
        "fixture-profile": {
          organization_id: "fixture-organization",
          authentication: {
            type: "oidc_federation",
            federation_rule_id: "fixture-rule",
            identity_token: "fixture-federation-token",
          },
        },
      },
    };

    await writeFile(
      path.join(inheritedAnthropic, "fixture-federation.json"),
      JSON.stringify(federationProfile),
    );

    const markerGate = path.join(desktop.directory, "parallel-markers");
    const launchEnvironment = {
      ...environment,
      ANTHROPIC_API_KEY: "fixture-api-key",
      ANTHROPIC_CONFIG_DIR: inheritedAnthropic,
      CLAUDE_SECURESTORAGE_CONFIG_DIR: path.join(desktop.directory, "inherited-secure-storage"),
      CHEF_FIXTURE_MARKER_GATE: markerGate,
    };

    let window = await desktop.launch(launchEnvironment);
    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    const createName = window.getByRole("textbox", { name: "Account name", exact: true });
    const create = async (name: string) => {
      await createName.fill(name);
      await createName.press("Enter");

      await expect
        .poll(
          async () =>
            (await snapshot(window)).agentAccounts.find((account) => account.name === name)?.id,
        )
        .toBeTruthy();

      await expect(createName).toBeEnabled();
      await expect(createName).toHaveValue("");
      await expect(createName).toBeFocused();

      return (await snapshot(window)).agentAccounts.find((account) => account.name === name)!;
    };

    const a = await create("Claude A");
    const b = await create("Claude B");

    expect(await accountStatus(window, a.id)).toMatchObject({
      available: true,
      authentication: "required",
    });

    expect(await accountStatus(window, b.id)).toMatchObject({
      available: true,
      authentication: "required",
    });

    const nativeDefault = (await snapshot(window)).agentAccounts.find(
      (account) => account.harnessId === "claude" && account.configDirectory === null,
    )!;

    expect(await accountStatus(window, nativeDefault.id)).toMatchObject({
      authentication: "ready",
      authKind: "api-key",
    });

    await createName.fill(a.name);
    await createName.press("Enter");

    await expect(window.getByRole("alert")).toBeVisible();
    await expect(createName).toHaveValue(a.name);
    await expect(createName).toBeFocused();

    const unused = await create("Unused profile");

    await expect(
      window.getByRole("button", { name: `Rename ${unused.name}`, exact: true }),
    ).toBeEnabled();

    await window.getByRole("button", { name: `Rename ${unused.name}`, exact: true }).focus();
    await window.keyboard.press("Enter");
    const renameName = window.getByRole("textbox", {
      name: `Account name for ${unused.name}`,
      exact: true,
    });

    await expect(renameName).toBeFocused();

    await renameName.fill("Discarded rename");
    await renameName.press("Escape");

    await expect(
      window.getByRole("button", { name: `Rename ${unused.name}`, exact: true }),
    ).toBeFocused();

    expect(
      (await snapshot(window)).agentAccounts.find((account) => account.id === unused.id)?.name,
    ).toBe(unused.name);

    await window.keyboard.press("Enter");

    await expect(renameName).toBeFocused();

    await renameName.fill("Unused renamed");
    await renameName.press("Enter");

    await expect
      .poll(
        async () =>
          (await snapshot(window)).agentAccounts.find((account) => account.id === unused.id)?.name,
      )
      .toBe("Unused renamed");

    expect(
      (await snapshot(window)).agentAccounts.find((account) => account.id === unused.id)
        ?.configDirectory,
    ).toBe(unused.configDirectory);

    const preservedNativeFile = path.join(unused.configDirectory!, "owned-native-state.txt");
    const preservedNativeContents = `NATIVE_${randomUUID()}`;
    await writeFile(preservedNativeFile, preservedNativeContents);
    await window.getByRole("button", { name: "Remove Unused renamed", exact: true }).focus();
    await window.keyboard.press("Enter");
    await window.getByRole("button", { name: "Confirm removal", exact: true }).focus();
    await window.keyboard.press("Enter");

    await expect
      .poll(async () =>
        (await snapshot(window)).agentAccounts.some((account) => account.id === unused.id),
      )
      .toBe(false);

    expect(await readFile(preservedNativeFile, "utf8")).toBe(preservedNativeContents);
    await expect(createName).toBeFocused();

    const refusedDefault = await request(window, {
      type: "remove-agent-account",
      agentAccountId: nativeDefault.id,
    });

    expect(refusedDefault).toMatchObject({ type: "error", field: "account" });
    expect(
      (await snapshot(window)).agentAccounts.some((account) => account.id === nativeDefault.id),
    ).toBe(true);

    const parentB = {
      ...process.env,
      ...launchEnvironment,
      CLAUDE_CONFIG_DIR: b.configDirectory!,
      ANTHROPIC_CONFIG_DIR: path.join(b.configDirectory!, "anthropic"),
    };

    const loginA = window.getByRole("textbox", {
      name: `Login command for ${a.name}`,
      exact: true,
    });

    await loginA.focus();
    const commandA = await loginA.inputValue();

    expect(
      await loginA.evaluate((element: HTMLInputElement) =>
        element.value.slice(element.selectionStart ?? 0, element.selectionEnd ?? 0),
      ),
    ).toBe(commandA);

    execFileSync("/bin/sh", ["-c", commandA], { env: parentB });

    expect(await accountStatus(window, a.id)).toMatchObject({
      authentication: "ready",
      authKind: "subscription",
      identity: "fixture-native@example.invalid",
    });

    expect(await accountStatus(window, b.id)).toMatchObject({ authentication: "required" });

    const commandB = await window
      .getByRole("textbox", { name: `Login command for ${b.name}`, exact: true })
      .inputValue();

    execFileSync("/bin/sh", ["-c", commandB], { env: parentB });

    expect(await accountStatus(window, b.id)).toMatchObject({
      authentication: "ready",
      authKind: "subscription",
    });

    expect(await accountStatus(window, nativeDefault.id)).toMatchObject({ authKind: "api-key" });

    await window.getByRole("button", { name: "Refresh accounts", exact: true }).focus();
    await window.keyboard.press("Enter");

    const createdProject = await request(window, {
      type: "create-project",
      name: "Parallel private profiles",
      sources: [],
    });

    if (createdProject.type !== "project-created") throw new Error("Expected real account Project");
    await window.getByRole("link", { name: "Exit settings", exact: true }).focus();
    await window.keyboard.press("Enter");
    const selector = window.getByRole("combobox", { name: "Agent account", exact: true });

    await expect(selector).toBeEnabled();

    await selector.focus();

    await expect(selector).toBeFocused();

    await window.keyboard.press("Space");

    await expect(selector).toHaveAttribute("aria-expanded", "true");

    await window.getByRole("option", { name: `${a.name} · Claude Code`, exact: true }).focus();
    await window.keyboard.press("Enter");
    const nativeEnvironmentA = {
      ...environment,
      CLAUDE_CONFIG_DIR: a.configDirectory!,
      ANTHROPIC_CONFIG_DIR: path.join(a.configDirectory!, "anthropic"),
    };

    execFileSync(path.join(fixture.binDirectory, "claude"), ["--fixture-connect-api"], {
      env: nativeEnvironmentA,
    });

    expect(await accountStatus(window, a.id)).toMatchObject({
      authentication: "ready",
      authKind: "api-key",
    });

    await window
      .getByLabel("Prompt", { exact: true })
      .fill("Keep this draft until subscription sign-in");

    await window.getByRole("button", { name: "Start conversation", exact: true }).focus();
    await window.keyboard.press("Enter");

    await expect(window.getByRole("alert")).toBeVisible();
    expect((await snapshot(window)).threads).toEqual([]);
    await expect(window.getByLabel("Prompt", { exact: true })).toHaveValue(
      "Keep this draft until subscription sign-in",
    );

    await expect(selector).toContainText(a.name);
    await expect(selector).toBeFocused();

    await window.getByRole("button", { name: "Refresh accounts", exact: true }).focus();
    await window.keyboard.press("Enter");
    const draft = window.getByLabel("Prompt", { exact: true });
    const startButton = window.getByRole("button", { name: "Start conversation", exact: true });

    await expect(startButton).toBeDisabled();
    await expect(draft).toBeEnabled();
    await expect(draft).toHaveValue("Keep this draft until subscription sign-in");
    await expect(selector).toContainText(a.name);

    await draft.fill("Edited draft while this profile uses API billing");
    await draft.press("Enter");

    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue("Edited draft while this profile uses API billing");
    expect((await snapshot(window)).threads).toEqual([]);

    const disabledStart = await startButton.boundingBox();

    if (!disabledStart) throw new Error("Expected a visible disabled start action");
    await window.mouse.click(
      disabledStart.x + disabledStart.width / 2,
      disabledStart.y + disabledStart.height / 2,
    );

    expect((await snapshot(window)).threads).toEqual([]);
    await expect(selector).toContainText(a.name);

    execFileSync("/bin/sh", ["-c", commandA], { env: parentB });
    await window.getByRole("button", { name: "Refresh accounts", exact: true }).focus();
    await window.keyboard.press("Enter");

    expect(await accountStatus(window, a.id)).toMatchObject({
      authentication: "ready",
      authKind: "subscription",
    });

    await expect(selector).toContainText(a.name);
    await expect(draft).toHaveValue("Edited draft while this profile uses API billing");
    await expect(startButton).toBeEnabled();

    const markerA = `A_${randomUUID()}`;
    const markerB = `B_${randomUUID()}`;
    const start = async (accountId: string, marker: string) => {
      const reply = await request(window, {
        type: "start-conversation",
        projectId: createdProject.projectId,
        agentAccountId: accountId,
        mode: "checkout",
        prompt: `Remember marker: ${marker}`,
        repositoryIds: [],
      });

      if (reply.type !== "conversation-started")
        throw new Error("Expected real native account Thread");

      return reply.threadId;
    };

    let threadA: string;
    let threadB: string;

    try {
      await draft.fill(`Remember marker: ${markerA}`);
      await startButton.focus();
      await window.keyboard.press("Enter");

      await expect
        .poll(
          async () =>
            (await snapshot(window)).threads.filter((thread) => thread.agentAccountId === a.id)
              .length,
        )
        .toBe(1);

      const startedA = (await snapshot(window)).threads.find(
        (thread) => thread.agentAccountId === a.id,
      );

      if (!startedA) throw new Error("Expected the selected account's native UI-started Thread");
      threadA = startedA.id;
      threadB = await start(b.id, markerB);

      await expect
        .poll(
          async () =>
            (await readdir(desktop.directory)).filter(
              (file) => file.startsWith("parallel-markers.") && file.endsWith(".waiting"),
            ).length,
        )
        .toBe(2);

      for (const id of [threadA, threadB]) {
        const history = await request(window, { type: "conversation", threadId: id, after: 0 });

        if (history.type !== "conversation-state")
          throw new Error("Expected concurrently running durable Thread");

        expect(history.events.filter((event) => event.type === "run-status").at(-1)?.status).toBe(
          "running",
        );
      }
    } finally {
      // Native fixture watchers are released before owned daemon cleanup, including failures.
      await writeFile(`${markerGate}.released`, "");
    }

    await Promise.all([settledHistory(window, threadA), settledHistory(window, threadB)]);
    const owns = (await snapshot(window)).threads;

    expect(owns.find((thread) => thread.id === threadA)?.agentAccountId).toBe(a.id);
    expect(owns.find((thread) => thread.id === threadB)?.agentAccountId).toBe(b.id);

    await openThread(window, threadA);

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }),
    ).toContainText(markerA);

    await openThread(window, threadB);

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }),
    ).toContainText(markerB);

    await closeChat(window);

    await expect(
      window.getByRole("link", { name: `Agent account: ${b.name} · Claude Code`, exact: true }),
    ).toBeVisible();

    await window
      .getByRole("link", { name: `Agent account: ${b.name} · Claude Code`, exact: true })
      .focus();

    await window.keyboard.press("Enter");

    await expect(
      window.getByRole("button", { name: `Remove ${b.name}`, exact: true }),
    ).toBeDisabled();

    expect(
      await request(window, { type: "remove-agent-account", agentAccountId: b.id }),
    ).toMatchObject({ type: "error", field: "account" });

    expect(
      (await snapshot(window)).threads.find((thread) => thread.id === threadB)?.agentAccountId,
    ).toBe(b.id);

    const nativeSessions = () =>
      Schema.decodeUnknownSync(Schema.parseJson(NativeSessions))(
        execFileSync(
          "node",
          [
            "-e",
            `const Sqlite = require("better-sqlite3"); const db = new Sqlite(process.argv[1]); try { console.log(JSON.stringify(db.prepare("SELECT id AS threadId, harness_session_id AS sessionId, harness_session_cwd AS cwd FROM threads WHERE id IN (?, ?) ORDER BY id").all(process.argv[2], process.argv[3]))); } finally { db.close(); }`,
            path.join(desktop.dataDirectory, "chef.sqlite"),
            threadA,
            threadB,
          ],
          { encoding: "utf8", cwd: process.cwd() },
        ),
      );

    const changeNativeSession = (id: string, session: string) => {
      execFileSync(
        "node",
        [
          "-e",
          `const Sqlite = require("better-sqlite3"); const db = new Sqlite(process.argv[1]); try { db.prepare("UPDATE threads SET harness_session_id = ? WHERE id = ?").run(process.argv[3], process.argv[2]); } finally { db.close(); }`,
          path.join(desktop.dataDirectory, "chef.sqlite"),
          id,
          session,
        ],
        { cwd: process.cwd() },
      );
    };

    const previousNativeSessions = nativeSessions();
    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(launchEnvironment);
    const recall = async (id: string, marker: string) => {
      const previous = await request(window, { type: "conversation", threadId: id, after: 0 });

      if (previous.type !== "conversation-state")
        throw new Error("Expected durable recall baseline");

      expect(
        await request(window, {
          type: "send-message",
          threadId: id,
          prompt: "Repeat marker",
          repositoryIds: [],
        }),
      ).toMatchObject({ type: "conversation-ack" });

      const history = await settledHistory(window, id);
      const resumedText = history.events
        .filter(
          (event): event is Extract<ConversationEvent, { type: "message-delta" }> =>
            event.sequence > previous.cursor && event.type === "message-delta",
        )
        .map((event) => event.text)
        .join("");

      expect(resumedText).toContain(marker);
      expect(resumedText).not.toContain(marker === markerA ? markerB : markerA);

      return history;
    };

    await Promise.all([recall(threadA, markerA), recall(threadB, markerB)]);

    expect(nativeSessions()).toEqual(previousNativeSessions);

    const nativeA = previousNativeSessions.find((session) => session.threadId === threadA)!;
    const nativeB = previousNativeSessions.find((session) => session.threadId === threadB)!;
    await desktop.close();
    await desktop.stopDaemon();
    changeNativeSession(threadB, nativeA.sessionId);
    window = await desktop.launch(launchEnvironment);

    expect(await accountStatus(window, b.id)).toMatchObject({
      authentication: "ready",
      authKind: "subscription",
    });

    const beforeMismatch = await request(window, {
      type: "conversation",
      threadId: threadB,
      after: 0,
    });

    if (beforeMismatch.type !== "conversation-state")
      throw new Error("Expected native mismatch baseline");

    expect(
      await request(window, {
        type: "send-message",
        threadId: threadB,
        prompt: "Repeat marker",
        repositoryIds: [],
      }),
    ).toMatchObject({ type: "conversation-ack" });

    const mismatch = await settledHistory(window, threadB, "failed");

    expect(mismatch.events.filter((event) => event.sequence <= beforeMismatch.cursor)).toEqual(
      beforeMismatch.events,
    );

    expect(
      mismatch.events.filter(
        (event) =>
          event.sequence > beforeMismatch.cursor &&
          event.type === "message-delta" &&
          (event.text.includes(markerA) || event.text.includes(markerB)),
      ),
    ).toEqual([]);

    expect(mismatch.thread.agentAccountId).toBe(b.id);

    await desktop.close();
    await desktop.stopDaemon();
    changeNativeSession(threadB, nativeB.sessionId);
    window = await desktop.launch(launchEnvironment);
    const recoveredB = await recall(threadB, markerB);

    expect(recoveredB.events.filter((event) => event.sequence <= mismatch.cursor)).toEqual(
      mismatch.events,
    );

    expect(nativeSessions()).toEqual(previousNativeSessions);
    expect(
      (await snapshot(window)).threads.find((thread) => thread.id === threadA)?.agentAccountId,
    ).toBe(a.id);

    expect(
      (await snapshot(window)).threads.find((thread) => thread.id === threadB)?.agentAccountId,
    ).toBe(b.id);

    expect((await stat(a.configDirectory!)).isDirectory()).toBe(true);
    expect((await stat(path.join(a.configDirectory!, "anthropic"))).isDirectory()).toBe(true);

    await openThread(window, threadA);

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }).last(),
    ).toContainText(markerA);

    await openThread(window, threadB);
    await window.getByRole("button", { name: "Add pane", exact: true }).click();
    await window.getByRole("button", { name: "Reopen closed tab", exact: true }).click();
    await window.getByRole("menuitem", { name: "Reopen Chat", exact: true }).click();

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }).last(),
    ).toContainText(markerB);

    for (const theme of ["Light", "Dark"]) {
      await desktop.resize(1280, 900);
      await window.getByRole("link", { name: "Settings", exact: true }).click();
      await window.getByRole("link", { name: "Appearance", exact: true }).click();
      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name: theme, exact: true })
        .click();

      await window.getByRole("link", { name: "Agent accounts", exact: true }).click();
      await desktop.resize(720, 600, 2);
      await window.getByRole("button", { name: "Refresh accounts", exact: true }).focus();
      await desktop.screenshot(
        test.info().outputPath(`private-accounts-${theme.toLowerCase()}-720-200-percent.png`),
      );

      const createName = window.getByRole("textbox", { name: "Account name", exact: true });
      const createButton = window.getByRole("button", {
        name: "Create Claude account",
        exact: true,
      });

      await expect(createName).toBeEnabled();

      await createName.focus();
      await expectReachableWithoutScrolling(createName);
      await createName.press("Tab");

      await expect(createButton).toBeFocused();

      await expectReachableWithoutScrolling(createButton);
      await desktop.screenshot(
        test.info().outputPath(`private-account-create-${theme.toLowerCase()}-720-200-percent.png`),
      );

      const renameButton = window.getByRole("button", { name: `Rename ${a.name}`, exact: true });
      await renameButton.focus();
      await expectReachableWithoutScrolling(renameButton);
      await renameButton.press("Enter");

      const renameName = window.getByRole("textbox", {
        name: `Account name for ${a.name}`,
        exact: true,
      });

      await expect(renameName).toBeFocused();

      await expectReachableWithoutScrolling(renameName);
      await renameName.press("Tab");

      const saveName = window.getByRole("button", { name: "Save name", exact: true });

      await expect(saveName).toBeFocused();

      await expectReachableWithoutScrolling(saveName);
      await saveName.press("Tab");

      const cancelRename = window.getByRole("button", { name: "Cancel rename", exact: true });

      await expect(cancelRename).toBeFocused();

      await expectReachableWithoutScrolling(cancelRename);
      await desktop.screenshot(
        test.info().outputPath(`private-account-rename-${theme.toLowerCase()}-720-200-percent.png`),
      );

      await cancelRename.press("Enter");

      await expect(renameButton).toBeFocused();

      await expectReachableWithoutScrolling(renameButton);

      const removeButton = window.getByRole("button", { name: `Remove ${a.name}`, exact: true });

      await expect(removeButton).toBeDisabled();
      await expect(removeButton).toBeInViewport();

      await desktop.screenshot(
        test
          .info()
          .outputPath(`private-account-actions-${theme.toLowerCase()}-720-200-percent.png`),
      );

      await window
        .getByRole("textbox", { name: `Login command for ${a.name}`, exact: true })
        .focus();

      await desktop.screenshot(
        test
          .info()
          .outputPath(`private-account-command-${theme.toLowerCase()}-720-200-percent.png`),
      );

      await desktop.resize(1280, 900);
      await window.getByRole("link", { name: "Exit settings", exact: true }).click();
    }

    expect(await readFile(path.join(inheritedAnthropic, "fixture-federation.json"), "utf8")).toBe(
      JSON.stringify(federationProfile),
    );
  });
});
