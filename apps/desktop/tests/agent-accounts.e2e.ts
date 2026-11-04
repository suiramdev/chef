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
import { createRequire } from "node:module";
import { createConnection } from "node:net";
import path from "node:path";

import { ThreadEvent, MissionLayout, type AgentAccount, UUID } from "@chef/domain";
import { decodeResponse, isPush, type Command, type Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Effect, Schema } from "effect";
import type { Locator, Page } from "playwright";
import WebSocket from "ws";

import { forceClaudeVersionProbe, installClaudeFixture } from "./claude-fixture";
import { expectReachableWithoutScrolling, withDesktop } from "./desktop-fixture";
import { runEffect } from "./effect-runner";

async function chooseAccount(window: Page, name: string) {
  await window.getByRole("button", { name: /^Model: / }).click();
  const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
  await picker.getByRole("button", { name: new RegExp(`^${name}( \\(|$)`) }).click();
  const option = picker.getByRole("option", { name: /^Default( \(.+\))?$/ });

  await expect(option).not.toHaveAttribute("aria-disabled", "true");

  await option.click();

  await expect(picker).toHaveCount(0);
}

const LegacySeed = Schema.Struct({
  claudeMissionId: UUID,
  terminalMissionId: UUID,
  nativeSessionId: UUID,
  cwd: Schema.String,
  historyPrompt: Schema.String,
  historyReply: Schema.String,
  marker: Schema.String,
  events: Schema.Array(ThreadEvent),
  layout: MissionLayout,
});

const NativeSessions = Schema.Array(
  Schema.Struct({ missionId: UUID, sessionId: Schema.String, cwd: Schema.String }),
);

const MissingFile = Schema.Struct({ code: Schema.Literal("ENOENT") });

async function withCleanup<A>(body: () => Promise<A>, cleanup: () => Promise<void>) {
  return runEffect(Effect.promise(body).pipe(Effect.ensuring(Effect.promise(cleanup))));
}

async function waitingPid(file: string) {
  return runEffect(
    Effect.tryPromise({ try: () => readFile(file, "utf8"), catch: (cause) => cause }).pipe(
      Effect.map(Number),
      Effect.catchIf(Schema.is(MissingFile), () => Effect.succeed(0)),
    ),
  );
}

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected authoritative snapshot");
  return reply.snapshot;
}

async function otherClientRequest(dataDirectory: string, command: Command): Promise<Reply> {
  const client = new WebSocket("ws://localhost/", {
    createConnection: () => createConnection(path.join(dataDirectory, "daemon.sock")),
  });

  const id = randomUUID();

  return withCleanup(
    () =>
      new Promise<Reply>((resolve, reject) => {
        const deadline = AbortSignal.timeout(10_000);
        const abort = () => reject(new Error("Timed out waiting for the owned daemon"));
        deadline.addEventListener("abort", abort, { once: true });
        client.once("error", reject);
        client.once("close", () => {
          deadline.removeEventListener("abort", abort);
          reject(new Error("Daemon closed before its response"));
        });

        client.on("message", (bytes) =>
          Effect.try({
            try: () => decodeResponse(JSON.parse(bytes.toString())),
            catch: (cause) => cause,
          }).pipe(
            Effect.match({
              onFailure: reject,
              onSuccess: (reply) => {
                if (!isPush(reply) && reply.id === id) {
                  deadline.removeEventListener("abort", abort);
                  resolve(reply);
                }
              },
            }),
            Effect.runSync,
          ),
        );

        client.once("open", () => client.send(JSON.stringify({ id, command })));
      }),
    async () => client.terminate(),
  );
}

async function accountStatus(window: Page, id: string) {
  const reply = await request(window, { type: "agent-account-status", agentAccountId: id });

  if (reply.type !== "agent-account-status") throw new Error("Expected native account status");
  return reply.status;
}

async function accountUsage(window: Page, id: string) {
  const reply = await request(window, { type: "agent-account-usage", agentAccountId: id });

  if (reply.type !== "agent-account-usage") throw new Error("Expected native subscription usage");
  return reply.usage;
}

const fixtureSignInPage = "https://claude.example.invalid/oauth/authorize?code=true&fixture=1";

async function signInWithCode(scope: Page | Locator) {
  await scope.getByRole("button", { name: "Sign in with Claude", exact: true }).click();

  await expect(
    scope.getByRole("status").filter({ hasText: "Waiting for the browser sign-in…" }),
  ).toBeVisible();

  await expect(scope.getByRole("button", { name: "Cancel sign-in", exact: true })).toBeFocused();

  await scope.getByRole("button", { name: "Browser didn’t open?", exact: true }).click();

  await expect(
    scope.getByRole("link", { name: "Open the Claude sign-in page", exact: true }),
  ).toHaveAttribute("href", fixtureSignInPage);

  await scope.getByLabel("Authentication code", { exact: true }).fill("fixture-code");
  await scope.getByRole("button", { name: "Submit code", exact: true }).click();
}

async function signInNatively(window: Page, id: string) {
  const started = await request(window, { type: "start-agent-account-login", agentAccountId: id });

  if (started.type !== "agent-account-login") throw new Error("Expected a native sign-in");
  await request(window, {
    type: "submit-agent-account-login-code",
    agentAccountId: id,
    code: "fixture-code",
  });

  await expect.poll(async () => (await accountStatus(window, id)).authKind).toBe("subscription");
}

async function settledHistory(
  window: Page,
  missionId: string,
  status: "completed" | "failed" = "completed",
) {
  async function read() {
    const reply = await request(window, { type: "thread", missionId, after: 0 });

    if (reply.type !== "thread-state") throw new Error("Expected durable thread history");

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

async function openMission(window: Page, id: string) {
  await window.evaluate((missionId) => {
    location.hash = `/missions/${missionId}`;
  }, id);
}

async function closeChat(window: Page) {
  await window.getByRole("button", { name: "Pane actions for Thread", exact: true }).click();
  await window
    .getByRole("menu", { name: "Pane actions for Thread", exact: true })
    .getByRole("menuitem", { name: "Close pane", exact: true })
    .click();

  await expect(window.getByRole("region", { name: "Thread pane", exact: true })).toHaveCount(0);
}

test("browser sign-in connects only its default profile, then account selection starts a Mission with a durable header link", async () => {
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

    const claude = initial.agentAccounts.find((account) => account.harnessId === "claude")!;
    const codex = initial.agentAccounts.find((account) => account.harnessId === "codex")!;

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
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const selector = window.getByRole("button", { name: /^Model: / });

    await expect(selector).toBeEnabled();
    await expect(selector).toHaveAccessibleName(`Model: ${claude.name}, Default`);

    await selector.click();
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });

    await picker.getByRole("button", { name: new RegExp(`^${codex.name} \\(`) }).click();

    await expect(picker.getByRole("option", { name: "Default", exact: true })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await window.keyboard.press("Escape");

    await expect(selector).toHaveAccessibleName(`Model: ${claude.name}, Default`);

    const rejected = await window.evaluate(
      async (projectId) =>
        globalThis.window.chef
          .request({
            type: "start-mission",
            projectId,
            // @ts-expect-error Deliberately invalid historical payload exercises native request rejection.
            harnessId: "claude",
            mode: "worktree",
            prompt: "Historical payload",
            context: { mentions: [], attachmentIds: [] },
          })
          .catch(() => null),
      created.projectId,
    );

    expect(rejected === null || rejected.type === "error").toBe(true);

    await window.getByLabel("Prompt", { exact: true }).fill("Discuss the product");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window.getByRole("alert")).toBeVisible();
    await expect(window.getByLabel("Prompt", { exact: true })).toHaveText("Discuss the product");

    expect((await snapshot(window)).missions).toEqual([]);

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await window
      .getByRole("button", { name: `Account details for ${claude.name}`, exact: true })
      .click();

    await signInWithCode(window);

    await expect(
      window.getByRole("button", { name: `Account details for ${claude.name}`, exact: true }),
    ).toContainText("Connected as fixture-native@example.invalid");

    expect(await accountStatus(window, claude.id)).toMatchObject({
      available: true,
      authentication: "ready",
      authKind: "subscription",
    });

    expect(
      JSON.parse(
        execFileSync(executable, ["auth", "status"], {
          env: { ...nativeEnvironment, ...otherProfile },
          encoding: "utf8",
        }),
      ),
    ).toMatchObject({ loggedIn: false });

    await window.getByRole("link", { name: "Exit settings", exact: true }).focus();
    await window.keyboard.press("Enter");

    await expect(selector).toHaveAccessibleName(`Model: ${claude.name}, Default`);

    await window.getByLabel("Prompt", { exact: true }).fill("Discuss the product");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }),
    ).toContainText("Fixture streamed reply.");

    const mission = (await snapshot(window)).missions[0]!;
    await settledHistory(window, mission.id);

    expect(mission.agentAccountId).toBe(claude.id);
    expect(mission.harnessId).toBe("claude");

    await closeChat(window);

    const missionRoute = await window.evaluate(() => location.hash);
    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await expect(window.getByRole("heading", { name: "Provider", exact: true })).toBeVisible();

    await window.getByRole("link", { name: "Exit settings", exact: true }).click();

    for (const theme of ["Light", "Dark"]) {
      await desktop.resize(1280, 900);
      await window.getByRole("link", { name: "Settings", exact: true }).click();
      await window.getByRole("link", { name: "Appearance", exact: true }).click();
      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name: theme, exact: true })
        .click();

      await window.getByRole("link", { name: "Provider", exact: true }).click();
      await desktop.resize(1280, 900, 2);
      const refresh = window.getByRole("button", { name: "Refresh providers", exact: true });
      await refresh.focus();
      await expectReachableWithoutScrolling(refresh);
      await desktop.screenshot(
        test.info().outputPath(`agent-accounts-status-${theme.toLowerCase()}-200-percent.png`),
      );

      await window
        .getByRole("button", { name: `Account details for ${claude.name}`, exact: true })
        .click();

      const rename = window.getByRole("button", { name: `Rename ${claude.name}`, exact: true });

      await rename.scrollIntoViewIfNeeded();

      await expect(rename).toBeInViewport();

      await desktop.screenshot(
        test.info().outputPath(`agent-accounts-settings-${theme.toLowerCase()}-200-percent.png`),
      );

      await window.evaluate((route) => {
        location.hash = route;
      }, missionRoute);

      await expectReachableWithoutScrolling(
        window.getByRole("button", { name: "Add pane", exact: true }),
      );

      await desktop.screenshot(
        test
          .info()
          .outputPath(
            `default-account-header-thread-closed-${theme.toLowerCase()}-200-percent.png`,
          ),
      );
    }

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await expect(window.getByRole("heading", { name: "Provider", exact: true })).toBeVisible();

    expect(await accountStatus(window, codex.id)).toMatchObject({ available: false });
  });
});

test("migrated Claude Mission recalls old native memory only in its original profile, session and cwd across reopen", async () => {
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

    const nodeModulesHoldingSqlite = path.dirname(
      path.dirname(
        createRequire(path.join(process.cwd(), "package.json")).resolve(
          "better-sqlite3/package.json",
        ),
      ),
    );

    await symlink(nodeModulesHoldingSqlite, path.join(desktop.directory, "node_modules"), "dir");

    const seeded = Schema.decodeUnknownSync(Schema.fromJsonString(LegacySeed))(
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
    const legacy = migrated.missions.find((mission) => mission.id === seeded.claudeMissionId)!;

    expect(legacy.agentAccountId).toBe(claude.id);
    expect(legacy.layout).toEqual(seeded.layout);
    expect(legacy.workspaces).toContainEqual(
      expect.objectContaining({ workspacePath: seeded.cwd }),
    );

    expect(
      migrated.missions.find((mission) => mission.id === seeded.terminalMissionId)?.agentAccountId,
    ).toBeNull();

    const history = await request(window, { type: "thread", missionId: legacy.id, after: 0 });

    if (history.type !== "thread-state") throw new Error("Expected migrated durable history");

    expect(history.events).toEqual(seeded.events);

    await openMission(window, legacy.id);

    await expect(window.getByRole("article", { name: "You message", exact: true })).toContainText(
      seeded.historyPrompt,
    );

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }),
    ).toContainText(seeded.historyReply);

    async function recall(currentWindow: Page) {
      const messages = currentWindow.getByRole("article", { name: "claude message", exact: true });
      const previous = await request(currentWindow, {
        type: "thread",
        missionId: legacy.id,
        after: 0,
      });

      if (previous.type !== "thread-state") throw new Error("Expected durable transcript baseline");

      const previousCount = new Set(
        previous.events
          .filter(
            (event): event is Extract<ThreadEvent, { type: "message-start" }> =>
              event.type === "message-start" && event.role === "assistant",
          )
          .map((event) => event.messageId),
      ).size;

      await expect(messages).toHaveCount(previousCount);

      const reply = await request(currentWindow, {
        type: "send-message",
        missionId: legacy.id,
        prompt: "Repeat marker",
        context: { mentions: [], attachmentIds: [] },
        model: null,
        effort: null,
        fastMode: false,
        approvalMode: "ask",
      });

      expect(reply.type).toBe("thread-ack");

      const completed = await settledHistory(currentWindow, legacy.id);

      await expect(messages).toHaveCount(previousCount + 1);
      await expect(messages.last()).toContainText(seeded.marker);

      return completed;
    }

    const resumed = await recall(window);

    expect(resumed.events.slice(0, history.events.length)).toEqual(history.events);

    await openMission(window, seeded.terminalMissionId);

    await expect(window.getByRole("link", { name: /^Provider:/ })).toHaveCount(0);

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch({ ...environment, ...profile });
    const reopened = await snapshot(window);

    expect(reopened.agentAccounts).toEqual(migrated.agentAccounts);
    expect(reopened.missions.find((mission) => mission.id === legacy.id)).toMatchObject({
      id: legacy.id,
      agentAccountId: claude.id,
    });

    const replay = await request(window, { type: "thread", missionId: legacy.id, after: 0 });

    if (replay.type !== "thread-state") throw new Error("Expected durable thread");

    expect(replay.mission).toEqual(resumed.mission);
    expect(replay.events).toEqual(resumed.events);
    expect(replay.cursor).toBe(resumed.cursor);
    expect(replay.watermark).toBe(resumed.watermark);

    await openMission(window, legacy.id);
    await recall(window);

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch({ ...environment, ...otherProfile });

    expect(await accountStatus(window, claude.id)).toMatchObject({ authentication: "ready" });

    await openMission(window, legacy.id);

    expect(
      (
        await request(window, {
          type: "send-message",
          missionId: legacy.id,
          prompt: "Repeat marker",
          context: { mentions: [], attachmentIds: [] },
          model: null,
          effort: null,
          fastMode: false,
          approvalMode: "ask",
        })
      ).type,
    ).toBe("thread-ack");

    const failed = await settledHistory(window, legacy.id, "failed");

    await expect(window.getByRole("alert")).toBeVisible();
    expect(
      (await snapshot(window)).missions.find((mission) => mission.id === legacy.id)?.agentAccountId,
    ).toBe(claude.id);

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch({ ...environment, ...profile });
    await openMission(window, legacy.id);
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

    await window
      .getByRole("button", { name: `Account details for ${claude.name}`, exact: true })
      .click();

    await expect(
      window.getByRole("button", { name: "Sign in with Claude", exact: true }),
    ).toBeVisible();

    expect(await accountStatus(window, claude.id)).toMatchObject({
      available: true,
      authentication: "unknown",
      authKind: "api-key",
      identity: null,
    });

    await unlink(authFile);
    await window.getByRole("button", { name: "Refresh providers", exact: true }).click();

    expect(await accountStatus(window, claude.id)).toMatchObject({
      authentication: "unknown",
      authKind: "api-key",
      identity: null,
    });

    await writeFile(authFile, JSON.stringify({ loggedIn: false }));
    await window.getByRole("button", { name: "Refresh providers", exact: true }).click();

    expect(await accountStatus(window, claude.id)).toMatchObject({
      authentication: "required",
      authKind: "api-key",
      identity: null,
    });

    const created = await request(window, {
      type: "create-project",
      name: "Recovery",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected recovery Project");
    await window.getByRole("link", { name: "Exit settings", exact: true }).focus();
    await window.keyboard.press("Enter");
    const selector = window.getByRole("button", { name: /^Model: / });

    await expect(selector).toBeEnabled();
    await expect(selector).toHaveAccessibleName(`Model: ${claude.name}, Default`);

    await window.getByLabel("Prompt", { exact: true }).fill("Keep this draft while signing in");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window.getByRole("alert")).toBeVisible();
    expect((await snapshot(window)).missions).toEqual([]);
    await expect(window.getByLabel("Prompt", { exact: true })).toHaveText(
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

    await window.getByRole("button", { name: "Refresh providers", exact: true }).click();

    expect(await accountStatus(window, claude.id)).toMatchObject({
      authentication: "ready",
      authKind: "api-key",
      identity: null,
    });

    await expect(selector).toHaveAccessibleName(`Model: ${claude.name}, Default`);
    await expect(window.getByText(/API billing/).first()).toBeVisible();
    await expect(window.getByLabel("Prompt", { exact: true })).toHaveText(
      "Keep this draft while signing in",
    );

    expect((await snapshot(window)).missions).toEqual([]);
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

    await withCleanup(
      async () => {
        let probePid = 0;

        await expect
          .poll(async () => {
            probePid = await waitingPid(`${gate}.waiting`);

            return probePid;
          })
          .toBeGreaterThan(0);

        const claude = (await snapshot(window)).agentAccounts.find(
          (account) => account.harnessId === "claude",
        )!;

        const selector = window.getByRole("button", { name: /^Model: / });

        await expect(selector).toBeEnabled();
        await expect(selector).toHaveAccessibleName(
          `Model: ${claude.name}, Default (Fixture Opus)`,
        );

        process.kill(probePid, 0);
        await window.getByLabel("Prompt", { exact: true }).fill("Discuss the product");
        await window.getByRole("button", { name: "Start thread", exact: true }).click();

        await expect
          .poll(async () => (await snapshot(window)).missions[0]?.agentAccountId)
          .toBe(claude.id);

        const started = (await snapshot(window)).missions[0]!;

        await expect(
          window.getByRole("article", { name: "claude message", exact: true }),
        ).toContainText("Fixture streamed reply.");

        await settledHistory(window, started.id);
        process.kill(probePid, 0);
        await writeFile(gate, "");
      },
      () => writeFile(gate, ""),
    );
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

    const addAccount = window.getByRole("button", { name: "Add Provider", exact: true });
    const addDialog = window.getByRole("dialog", { name: "Add Provider", exact: true });
    const createName = addDialog.getByRole("textbox", { name: "Account name", exact: true });
    const compactAccounts = (await snapshot(window)).agentAccounts;

    await expect(createName).toBeHidden();

    for (const account of compactAccounts) {
      await expect(
        window.getByRole("button", { name: `Account details for ${account.name}`, exact: true }),
      ).toHaveAttribute("aria-expanded", "false");

      await expect(
        window.getByRole("button", { name: "Sign in with Claude", exact: true }),
      ).toBeHidden();

      await expect(
        window.getByRole("button", { name: `Rename ${account.name}`, exact: true }),
      ).toBeHidden();
    }

    const managedAccount = compactAccounts.find((account) => account.harnessId === "claude")!;
    const manageDefault = window.getByRole("button", {
      name: `Account details for ${managedAccount.name}`,
      exact: true,
    });

    const renameDefault = window.getByRole("button", {
      name: `Rename ${managedAccount.name}`,
      exact: true,
    });

    await manageDefault.focus();
    await manageDefault.press("Space");

    await expect(manageDefault).toHaveAttribute("aria-expanded", "true");
    await expect(manageDefault).toBeFocused();
    await expect(renameDefault).toBeVisible();
    await expect(
      window.getByRole("button", { name: "Sign in with Claude", exact: true }),
    ).toBeHidden();

    await window.keyboard.press("Tab");

    await expect(
      window.getByRole("switch", { name: `Use ${managedAccount.name}`, exact: true }),
    ).toBeFocused();

    await window.keyboard.press("Tab");

    await expect(renameDefault).toBeFocused();

    await manageDefault.focus();

    await manageDefault.press("Enter");

    await expect(manageDefault).toHaveAttribute("aria-expanded", "false");
    await expect(manageDefault).toBeFocused();
    await expect(renameDefault).toBeHidden();

    for (const close of ["Escape", "Close", "Cancel"] as const) {
      await test.step(`Add Provider closes with ${close} without creating a profile`, async () => {
        await addAccount.focus();
        await addAccount.press("Enter");

        await expect(addDialog).toBeVisible();

        const providers = addDialog.getByRole("radiogroup", { name: "Provider", exact: true });

        await expect(providers.getByRole("radio", { name: /Codex/ })).toBeDisabled();

        await providers.getByRole("radio", { name: /Claude Code/ }).press("Space");

        for (let tab = 0; tab < 8; tab++) {
          await window.keyboard.press("Tab");

          await expect
            .poll(() => addDialog.evaluate((element) => element.contains(document.activeElement)))
            .toBe(true);
        }

        if (close === "Cancel") {
          await addDialog.getByRole("button", { name: "Continue", exact: true }).press("Enter");

          await expect(createName).toBeFocused();

          await createName.fill("Cancelled profile");
          await addDialog.getByRole("button", { name: "Cancel", exact: true }).press("Enter");
        } else if (close === "Close") {
          await addDialog.getByRole("button", { name: "Close", exact: true }).press("Enter");
        } else {
          await window.keyboard.press("Escape");
        }

        await expect(addDialog).toBeHidden();
        await expect(addAccount).toBeFocused();
        await expect(manageDefault).toHaveAttribute("aria-expanded", "false");
        expect((await snapshot(window)).agentAccounts).toEqual(compactAccounts);
      });
    }

    const acquiredProfiles = async () =>
      (await readdir(path.join(desktop.dataDirectory, "agent-accounts")).catch(() => [])).sort();

    const create = async (name: string, completion: "Escape" | "Sign in") => {
      if (!(await addDialog.isVisible())) {
        await addAccount.focus();
        await addAccount.press("Enter");
        await addDialog.getByRole("radio", { name: /Claude Code/ }).press("Space");
        await addDialog.getByRole("button", { name: "Continue", exact: true }).press("Enter");
      }

      await expect(createName).toBeFocused();

      const registered = (await snapshot(window)).agentAccounts;
      const acquired = await acquiredProfiles();
      await createName.fill(name);
      await createName.press("Enter");
      const signIn = addDialog.getByRole("button", { name: "Sign in with Claude", exact: true });

      await expect(signIn).toBeFocused();
      expect((await snapshot(window)).agentAccounts).toEqual(registered);

      if (completion === "Escape") {
        await signIn.press("Enter");

        await expect(
          addDialog.getByRole("button", { name: "Cancel sign-in", exact: true }),
        ).toBeFocused();

        await window.keyboard.press("Escape");

        await expect(addDialog).toBeHidden();
        await expect(addAccount).toBeFocused();
        await expect.poll(acquiredProfiles).toEqual(acquired);
        expect((await snapshot(window)).agentAccounts).toEqual(registered);

        return undefined;
      }

      await signInWithCode(addDialog);

      await expect(addDialog).toBeHidden();
      await expect(addAccount).toBeFocused();

      const details = window.getByRole("button", {
        name: `Account details for ${name}`,
        exact: true,
      });

      await expect(details).toHaveAttribute("aria-expanded", "true");
      await expect(details).toContainText("Connected as fixture-native@example.invalid");

      return (await snapshot(window)).agentAccounts.find((account) => account.name === name)!;
    };

    await create("Abandoned profile", "Escape");
    const a = (await create("Claude A", "Sign in"))!;
    const b = (await create("Claude B", "Sign in"))!;

    for (const account of [a, b])
      expect(await accountStatus(window, account.id)).toMatchObject({
        available: true,
        authentication: "ready",
        authKind: "subscription",
        identity: "fixture-native@example.invalid",
      });

    const nativeDefault = (await snapshot(window)).agentAccounts.find(
      (account) => account.harnessId === "claude" && account.configDirectory === null,
    )!;

    expect(await accountStatus(window, nativeDefault.id)).toMatchObject({
      authentication: "ready",
      authKind: "api-key",
    });

    await addAccount.focus();
    await addAccount.press("Enter");
    await addDialog.getByRole("radio", { name: /Claude Code/ }).press("Space");
    await addDialog.getByRole("button", { name: "Continue", exact: true }).press("Enter");

    await createName.fill(a.name);
    await createName.press("Enter");

    await expect(addDialog.getByRole("alert")).toBeVisible();
    await expect(createName).toHaveValue(a.name);
    await expect(createName).toBeFocused();

    const unused = (await create("Unused profile", "Sign in"))!;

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

    await renameName.fill("Collapsed rename");
    const manageUnused = window.getByRole("button", {
      name: `Account details for ${unused.name}`,
      exact: true,
    });

    await manageUnused.focus();
    await manageUnused.press("Enter");

    await expect(manageUnused).toHaveAttribute("aria-expanded", "false");
    await expect(renameName).toBeHidden();
    await expect(manageUnused).toBeFocused();

    await manageUnused.press("Space");

    await expect(manageUnused).toHaveAttribute("aria-expanded", "true");
    await expect(renameName).toBeHidden();

    await window.getByRole("button", { name: `Rename ${unused.name}`, exact: true }).focus();
    await window.keyboard.press("Enter");

    await expect(renameName).toBeFocused();
    await expect(renameName).toHaveValue(unused.name);

    await renameName.fill("Unused renamed");
    await renameName.press("Enter");

    await expect
      .poll(
        async () =>
          (await snapshot(window)).agentAccounts.find((account) => account.id === unused.id)?.name,
      )
      .toBe("Unused renamed");

    await expect(
      window.getByRole("button", { name: "Rename Unused renamed", exact: true }),
    ).toBeFocused();

    expect(
      (await snapshot(window)).agentAccounts.find((account) => account.id === unused.id)
        ?.configDirectory,
    ).toBe(unused.configDirectory);

    const preservedNativeFile = path.join(unused.configDirectory!, "owned-native-state.txt");
    const preservedNativeContents = `NATIVE_${randomUUID()}`;
    await writeFile(preservedNativeFile, preservedNativeContents);
    const removeUnused = window.getByRole("button", {
      name: "Remove Unused renamed",
      exact: true,
    });

    const confirmRemoval = window.getByRole("button", { name: "Confirm removal", exact: true });
    await removeUnused.focus();
    await removeUnused.press("Enter");

    await expect(confirmRemoval).toBeFocused();

    await window.getByRole("button", { name: "Cancel removal", exact: true }).focus();
    await window.keyboard.press("Enter");

    await expect(confirmRemoval).toBeHidden();
    await expect(removeUnused).toBeFocused();
    expect((await snapshot(window)).agentAccounts.some((account) => account.id === unused.id)).toBe(
      true,
    );

    await removeUnused.press("Enter");

    await expect(confirmRemoval).toBeFocused();

    await confirmRemoval.press("Enter");

    await expect
      .poll(async () =>
        (await snapshot(window)).agentAccounts.some((account) => account.id === unused.id),
      )
      .toBe(false);

    expect(await readFile(preservedNativeFile, "utf8")).toBe(preservedNativeContents);
    await expect(addAccount).toBeFocused();

    const refusedDefault = await request(window, {
      type: "remove-agent-account",
      agentAccountId: nativeDefault.id,
    });

    expect(refusedDefault).toMatchObject({ type: "error", field: "account" });
    expect(
      (await snapshot(window)).agentAccounts.some((account) => account.id === nativeDefault.id),
    ).toBe(true);

    for (const account of [a, b])
      execFileSync(path.join(fixture.binDirectory, "claude"), ["--fixture-disconnect"], {
        env: {
          ...launchEnvironment,
          CLAUDE_CONFIG_DIR: account.configDirectory!,
          ANTHROPIC_CONFIG_DIR: path.join(account.configDirectory!, "anthropic"),
          CLAUDE_SECURESTORAGE_CONFIG_DIR: undefined,
        },
        timeout: 10_000,
      });

    await window.getByRole("button", { name: "Refresh providers", exact: true }).click();
    const manageA = window.getByRole("button", {
      name: `Account details for ${a.name}`,
      exact: true,
    });

    await expect(manageA).toContainText("Sign-in required");

    if ((await manageA.getAttribute("aria-expanded")) !== "true") await manageA.click();

    await signInWithCode(window);

    await expect(manageA).toContainText("Connected as fixture-native@example.invalid");

    expect(await accountStatus(window, a.id)).toMatchObject({
      authentication: "ready",
      authKind: "subscription",
      identity: "fixture-native@example.invalid",
    });

    expect(await accountStatus(window, b.id)).toMatchObject({ authentication: "required" });

    const manageB = window.getByRole("button", {
      name: `Account details for ${b.name}`,
      exact: true,
    });

    if ((await manageB.getAttribute("aria-expanded")) !== "true") await manageB.click();

    await signInWithCode(window);

    await expect(manageB).toContainText("Connected as fixture-native@example.invalid");

    expect(await accountStatus(window, b.id)).toMatchObject({
      authentication: "ready",
      authKind: "subscription",
    });

    expect(await accountStatus(window, nativeDefault.id)).toMatchObject({ authKind: "api-key" });

    await window.getByRole("button", { name: "Refresh providers", exact: true }).focus();
    await window.keyboard.press("Enter");

    const createdProject = await request(window, {
      type: "create-project",
      name: "Parallel private profiles",
      sources: [],
    });

    if (createdProject.type !== "project-created") throw new Error("Expected real account Project");
    await window.getByRole("link", { name: "Exit settings", exact: true }).focus();
    await window.keyboard.press("Enter");
    const selector = window.getByRole("button", { name: /^Model: / });

    await expect(selector).toBeEnabled();

    await selector.focus();

    await expect(selector).toBeFocused();

    await window.keyboard.press("Space");
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });

    await expect(picker.getByRole("combobox", { name: "Search models" })).toBeFocused();

    await window.keyboard.press("Shift+Tab");
    await picker.getByRole("button", { name: new RegExp(`^${a.name}( \\(|$)`) }).focus();
    await window.keyboard.press("Enter");
    await window.keyboard.press("ArrowRight");
    await window.keyboard.press("Enter");

    await expect(picker).toHaveCount(0);
    await expect(selector).toHaveAccessibleName(`Model: ${a.name}, Default (Fixture Opus)`);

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

    await window.getByRole("button", { name: "Start thread", exact: true }).focus();
    await window.keyboard.press("Enter");

    await expect(window.getByRole("alert")).toBeVisible();
    expect((await snapshot(window)).missions).toEqual([]);
    await expect(window.getByLabel("Prompt", { exact: true })).toHaveText(
      "Keep this draft until subscription sign-in",
    );

    await expect(selector).toHaveAccessibleName(`Model: ${a.name}, Default (Fixture Opus)`);
    await expect(selector).toBeFocused();

    await window.getByRole("button", { name: "Refresh providers", exact: true }).focus();
    await window.keyboard.press("Enter");
    const draft = window.getByLabel("Prompt", { exact: true });
    const startButton = window.getByRole("button", { name: "Start thread", exact: true });

    await expect(startButton).toBeDisabled();
    await expect(draft).toBeEnabled();
    await expect(draft).toHaveText("Keep this draft until subscription sign-in");
    await expect(selector).toHaveAccessibleName(`Model: ${a.name}, Default (Fixture Opus)`);

    await draft.fill("Edited draft while this profile uses API billing");
    await draft.press("Enter");

    await expect(draft).toBeFocused();
    await expect(draft).toHaveText("Edited draft while this profile uses API billing");
    expect((await snapshot(window)).missions).toEqual([]);

    const disabledStart = await startButton.boundingBox();

    if (!disabledStart) throw new Error("Expected a visible disabled start action");
    await window.mouse.click(
      disabledStart.x + disabledStart.width / 2,
      disabledStart.y + disabledStart.height / 2,
    );

    expect((await snapshot(window)).missions).toEqual([]);
    await expect(selector).toHaveAccessibleName(`Model: ${a.name}, Default (Fixture Opus)`);

    await signInNatively(window, a.id);

    await expect(startButton).toBeEnabled();
    await expect(selector).toHaveAccessibleName(`Model: ${a.name}, Default (Fixture Opus)`);
    await expect(draft).toHaveText("Edited draft while this profile uses API billing");

    expect(await accountStatus(window, a.id)).toMatchObject({
      authentication: "ready",
      authKind: "subscription",
    });

    const markerA = `A_${randomUUID()}`;
    const markerB = `B_${randomUUID()}`;
    const start = async (accountId: string, marker: string) => {
      const reply = await request(window, {
        type: "start-mission",
        projectId: createdProject.projectId,
        agentAccountId: accountId,
        mode: "checkout",
        prompt: `Remember marker: ${marker}`,
        context: { mentions: [], attachmentIds: [] },
        model: null,
        effort: null,
        fastMode: false,
        approvalMode: "ask",
      });

      if (reply.type !== "mission-started") throw new Error("Expected real native account Mission");

      return reply.missionId;
    };

    const [missionA, missionB] = await withCleanup(
      async () => {
        await draft.fill(`Remember marker: ${markerA}`);
        await startButton.focus();
        await window.keyboard.press("Enter");

        await expect
          .poll(
            async () =>
              (await snapshot(window)).missions.filter((mission) => mission.agentAccountId === a.id)
                .length,
          )
          .toBe(1);

        const startedA = (await snapshot(window)).missions.find(
          (mission) => mission.agentAccountId === a.id,
        );

        if (!startedA) throw new Error("Expected the selected account's native UI-started Mission");
        const startedB = await start(b.id, markerB);

        await expect
          .poll(
            async () =>
              (await readdir(desktop.directory)).filter(
                (file) => file.startsWith("parallel-markers.") && file.endsWith(".waiting"),
              ).length,
          )
          .toBe(2);

        for (const id of [startedA.id, startedB]) {
          const history = await request(window, { type: "thread", missionId: id, after: 0 });

          if (history.type !== "thread-state")
            throw new Error("Expected concurrently running durable Mission");

          expect(history.events.filter((event) => event.type === "run-status").at(-1)?.status).toBe(
            "running",
          );
        }

        return [startedA.id, startedB] as const;
      },
      () => writeFile(`${markerGate}.released`, ""),
    );

    await Promise.all([settledHistory(window, missionA), settledHistory(window, missionB)]);
    const owns = (await snapshot(window)).missions;

    expect(owns.find((mission) => mission.id === missionA)?.agentAccountId).toBe(a.id);
    expect(owns.find((mission) => mission.id === missionB)?.agentAccountId).toBe(b.id);

    await openMission(window, missionA);

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }),
    ).toContainText(markerA);

    await openMission(window, missionB);

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }),
    ).toContainText(markerB);

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    const manageBForRemoval = window.getByRole("button", {
      name: `Account details for ${b.name}`,
      exact: true,
    });

    if ((await manageBForRemoval.getAttribute("aria-expanded")) !== "true") {
      await manageBForRemoval.click();
    }

    await expect(manageBForRemoval).toHaveAttribute("aria-expanded", "true");

    await expect(
      window.getByRole("button", { name: `Remove ${b.name}`, exact: true }),
    ).toBeDisabled();

    expect(
      await request(window, { type: "remove-agent-account", agentAccountId: b.id }),
    ).toMatchObject({ type: "error", field: "account" });

    expect(
      (await snapshot(window)).missions.find((mission) => mission.id === missionB)?.agentAccountId,
    ).toBe(b.id);

    const nativeSessions = () =>
      Schema.decodeUnknownSync(Schema.fromJsonString(NativeSessions))(
        execFileSync(
          "node",
          [
            "-e",
            `const Sqlite = require("better-sqlite3"); const db = new Sqlite(process.argv[1]); try { console.log(JSON.stringify(db.prepare("SELECT id AS missionId, json_extract(resume_token, '$.value') AS sessionId, json_extract(resume_token, '$.cwd') AS cwd FROM threads WHERE id IN (?, ?) ORDER BY id").all(process.argv[2], process.argv[3]))); } finally { db.close(); }`,
            path.join(desktop.dataDirectory, "chef.sqlite"),
            missionA,
            missionB,
          ],
          { encoding: "utf8", cwd: process.cwd() },
        ),
      );

    const changeNativeSession = (id: string, session: string) => {
      execFileSync(
        "node",
        [
          "-e",
          `const Sqlite = require("better-sqlite3"); const db = new Sqlite(process.argv[1]); try { db.prepare("UPDATE threads SET resume_token = json_set(resume_token, '$.value', ?) WHERE id = ?").run(process.argv[3], process.argv[2]); } finally { db.close(); }`,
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
      const previous = await request(window, { type: "thread", missionId: id, after: 0 });

      if (previous.type !== "thread-state") throw new Error("Expected durable recall baseline");

      expect(
        await request(window, {
          type: "send-message",
          missionId: id,
          prompt: "Repeat marker",
          context: { mentions: [], attachmentIds: [] },
          model: null,
          effort: null,
          fastMode: false,
          approvalMode: "ask",
        }),
      ).toMatchObject({ type: "thread-ack" });

      const history = await settledHistory(window, id);
      const resumedText = history.events
        .filter(
          (event): event is Extract<ThreadEvent, { type: "message-delta" }> =>
            event.sequence > previous.cursor && event.type === "message-delta",
        )
        .map((event) => event.text)
        .join("");

      expect(resumedText).toContain(marker);
      expect(resumedText).not.toContain(marker === markerA ? markerB : markerA);

      return history;
    };

    await Promise.all([recall(missionA, markerA), recall(missionB, markerB)]);

    expect(nativeSessions()).toEqual(previousNativeSessions);

    const nativeA = previousNativeSessions.find((session) => session.missionId === missionA)!;
    const nativeB = previousNativeSessions.find((session) => session.missionId === missionB)!;
    await desktop.close();
    await desktop.stopDaemon();
    changeNativeSession(missionB, nativeA.sessionId);
    window = await desktop.launch(launchEnvironment);

    expect(await accountStatus(window, b.id)).toMatchObject({
      authentication: "ready",
      authKind: "subscription",
    });

    const beforeMismatch = await request(window, {
      type: "thread",
      missionId: missionB,
      after: 0,
    });

    if (beforeMismatch.type !== "thread-state")
      throw new Error("Expected native mismatch baseline");

    expect(
      await request(window, {
        type: "send-message",
        missionId: missionB,
        prompt: "Repeat marker",
        context: { mentions: [], attachmentIds: [] },
        model: null,
        effort: null,
        fastMode: false,
        approvalMode: "ask",
      }),
    ).toMatchObject({ type: "thread-ack" });

    const mismatch = await settledHistory(window, missionB, "failed");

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

    expect(mismatch.mission.agentAccountId).toBe(b.id);

    await desktop.close();
    await desktop.stopDaemon();
    changeNativeSession(missionB, nativeB.sessionId);
    window = await desktop.launch(launchEnvironment);
    const recoveredB = await recall(missionB, markerB);

    expect(recoveredB.events.filter((event) => event.sequence <= mismatch.cursor)).toEqual(
      mismatch.events,
    );

    expect(nativeSessions()).toEqual(previousNativeSessions);
    expect(
      (await snapshot(window)).missions.find((mission) => mission.id === missionA)?.agentAccountId,
    ).toBe(a.id);

    expect(
      (await snapshot(window)).missions.find((mission) => mission.id === missionB)?.agentAccountId,
    ).toBe(b.id);

    expect((await stat(a.configDirectory!)).isDirectory()).toBe(true);
    expect((await stat(path.join(a.configDirectory!, "anthropic"))).isDirectory()).toBe(true);

    await openMission(window, missionA);

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }).last(),
    ).toContainText(markerA);

    await openMission(window, missionB);

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }).last(),
    ).toContainText(markerB);

    await closeChat(window);
    await window.getByRole("button", { name: "Add pane", exact: true }).click();
    await window.getByRole("button", { name: "Reopen closed tab", exact: true }).click();
    await window.getByRole("menuitem", { name: "Reopen Thread", exact: true }).click();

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

      await window.getByRole("link", { name: "Provider", exact: true }).click();
      await desktop.resize(720, 600, 2);
      await window.getByRole("button", { name: "Refresh providers", exact: true }).focus();
      await desktop.screenshot(
        test.info().outputPath(`private-accounts-${theme.toLowerCase()}-720-200-percent.png`),
      );

      await window.getByRole("button", { name: "Add Provider", exact: true }).focus();
      await window.keyboard.press("Enter");
      const dialog = window.getByRole("dialog", { name: "Add Provider", exact: true });
      await dialog.getByRole("radio", { name: /Claude Code/ }).press("Space");
      await dialog.getByRole("button", { name: "Continue", exact: true }).press("Enter");
      const createName = dialog.getByRole("textbox", { name: "Account name", exact: true });
      const createButton = dialog.getByRole("button", { name: "Continue", exact: true });

      await expect(createName).toBeEnabled();

      await createName.focus();
      await expectReachableWithoutScrolling(createName);

      for (let tab = 0; tab < 8; tab++) {
        if (await createButton.evaluate((element) => element === document.activeElement)) break;
        await window.keyboard.press("Tab");

        await expect
          .poll(() => dialog.evaluate((element) => element.contains(document.activeElement)))
          .toBe(true);
      }

      await expect(createButton).toBeFocused();

      await expectReachableWithoutScrolling(createButton);
      await desktop.screenshot(
        test.info().outputPath(`private-account-create-${theme.toLowerCase()}-720-200-percent.png`),
      );

      await dialog.getByRole("button", { name: "Cancel", exact: true }).focus();
      await window.keyboard.press("Enter");
      await window
        .getByRole("button", { name: `Account details for ${a.name}`, exact: true })
        .focus();

      await window.keyboard.press("Enter");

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

      await desktop.resize(1280, 900);
      await window.getByRole("link", { name: "Exit settings", exact: true }).click();
    }

    expect(await readFile(path.join(inheritedAnthropic, "fixture-federation.json"), "utf8")).toBe(
      JSON.stringify(federationProfile),
    );
  });
});

test("native subscription quotas stay profile-scoped, refresh honestly and never start a thread", async () => {
  test.skip(process.platform === "win32", "Controlled native Claude transport uses POSIX");
  test.setTimeout(120_000);

  await withDesktop(async (desktop) => {
    const { fixture, environment } = await controlledEnvironment(desktop.directory);
    const executable = path.join(fixture.binDirectory, "claude");
    const launchEnvironment = {
      ...environment,
      HOME: path.join(desktop.directory, "home"),
      CLAUDE_CONFIG_DIR: path.join(desktop.directory, "claude"),
      ANTHROPIC_CONFIG_DIR: path.join(desktop.directory, "anthropic"),
      CLAUDE_SECURESTORAGE_CONFIG_DIR: path.join(desktop.directory, "claude-secure-storage"),
    };

    await mkdir(launchEnvironment.HOME, { recursive: true });

    const native = (
      args: string[],
      profile: Record<string, string | undefined> = launchEnvironment,
    ) => execFileSync(executable, args, { env: profile });

    const quota = (fiveHour: number | null, weekly: number | null) => ({
      subscription_type: "team",
      rate_limits_available: true,
      rate_limits: {
        five_hour: { utilization: fiveHour, resets_at: "2030-01-01T05:00:00Z" },
        seven_day: { utilization: weekly, resets_at: "2030-01-07T00:00:00Z" },
      },
    });

    const logEntry = Schema.Struct({
      kind: Schema.String,
      pid: Schema.optional(Schema.Number),
      profile: Schema.optional(Schema.String),
      subtype: Schema.optional(Schema.String),
      skipBehaviors: Schema.optional(Schema.Boolean),
      selectors: Schema.optional(
        Schema.Struct({ CLAUDE_CONFIG_DIR: Schema.NullOr(Schema.String) }),
      ),
    });

    const logs = async () =>
      (await readFile(fixture.logFile, "utf8"))
        .split("\n")
        .filter(Boolean)
        .map((line) => Schema.decodeUnknownSync(Schema.fromJsonString(logEntry))(line));

    const alive = (pid: number) =>
      runEffect(
        Effect.try({ try: () => process.kill(pid, 0), catch: (cause) => cause }).pipe(
          Effect.catchIf(Schema.is(Schema.Struct({ code: Schema.Literal("ESRCH") })), () =>
            Effect.succeed(false),
          ),
        ),
      );

    const sessions = async () => {
      const root = environment.CHEF_FIXTURE_NATIVE_STATE_DIR;

      return (
        await Promise.all(
          (await readdir(root)).map(async (profile) =>
            (await readdir(path.join(root, profile, "sessions"))).map((file) =>
              path.join(profile, file),
            ),
          ),
        )
      )
        .flat()
        .sort();
    };

    const expectClosedProbes = async () => {
      const records = await logs();
      const usage = records.filter((entry) => entry.kind === "usage");

      expect(usage.length).toBeGreaterThan(0);

      for (const entry of usage) {
        if (entry.pid === undefined) throw new Error("Native quota record has no child PID");
        const pid = entry.pid;

        await expect
          .poll(() => alive(pid), { message: `Quota child ${pid} must exit` })
          .toBe(false);

        expect(records.filter((record) => record.kind === "prompt" && record.pid === pid)).toEqual(
          [],
        );

        expect(entry.skipBehaviors).toBe(true);
      }
    };

    native(["--fixture-connect-api"]);
    native(["--fixture-usage", JSON.stringify({ response: quota(44, 66) })]);
    const window = await desktop.launch(launchEnvironment);
    const initial = await snapshot(window);
    const api = initial.agentAccounts.find((account) => account.harnessId === "claude")!;
    const profiles: { account: AgentAccount; env: Record<string, string | undefined> }[] = [];

    for (const name of ["Quota A", "Quota B"]) {
      const reply = await request(window, {
        type: "create-agent-account",
        harnessId: "claude",
        name,
      });

      if (reply.type === "error") throw new Error(reply.message);
      const account = (await snapshot(window)).agentAccounts.find((value) => value.name === name);

      if (!account?.configDirectory) throw new Error("Expected a private native profile");
      profiles.push({
        account,
        env: {
          ...launchEnvironment,
          CLAUDE_CONFIG_DIR: account.configDirectory,
          ANTHROPIC_CONFIG_DIR: path.join(account.configDirectory, "anthropic"),
          CLAUDE_SECURESTORAGE_CONFIG_DIR: undefined,
        },
      });
    }

    const [a, b] = profiles;

    if (!a || !b) throw new Error("Expected two controlled subscription profiles");
    native(["--fixture-connect-subscription", "quota-a@example.invalid", "team"], a.env);
    native(["--fixture-connect-subscription", "quota-b@example.invalid", "team"], b.env);
    native(["--fixture-usage", JSON.stringify({ response: quota(0, 100) })], a.env);
    native(
      [
        "--fixture-usage",
        JSON.stringify({
          response: {
            ...quota(23.5, 67),
            rate_limits: {
              ...quota(23.5, 67).rate_limits,
              seven_day_opus: { utilization: 41, resets_at: null },
            },
          },
        }),
      ],
      b.env,
    );

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    const refresh = window.getByRole("button", { name: "Refresh providers", exact: true });

    await refresh.click();

    const expectPercent = async (name: string, label: string, percent: number) => {
      const profile = profiles.find((value) => value.account.name === name);

      if (!profile) throw new Error("Unknown controlled profile");
      const usage = await accountUsage(window, profile.account.id);

      expect(usage.status).toBe("available");
      expect(usage.windows.find((value) => value.label === label)).toMatchObject({
        utilization: percent,
        resetsAt: label === "5-hour" ? "2030-01-01T05:00:00Z" : "2030-01-07T00:00:00Z",
      });
    };

    for (const profile of [a, b]) {
      await expect(
        window.getByRole("button", {
          name: `Account details for ${profile.account.name}`,
          exact: true,
        }),
      ).toHaveAttribute("aria-expanded", "false");
    }

    await expect(window.getByText("quota-a@example.invalid", { exact: true })).toBeVisible();
    await expect(window.getByText("quota-b@example.invalid", { exact: true })).toBeVisible();
    await expect(
      window.getByRole("button", { name: `Account details for ${a.account.name}`, exact: true }),
    ).toContainText("Connected as quota-a@example.invalid · Claude Team Subscription");

    await expect(
      window.getByRole("button", { name: `Account details for ${b.account.name}`, exact: true }),
    ).toContainText("Connected as quota-b@example.invalid · Claude Team Subscription");

    {
      const records = await logs();
      const usage = records.filter((entry) => entry.kind === "usage");

      for (const entry of usage) {
        expect(entry.skipBehaviors).toBe(true);
        expect(
          records.filter((record) => record.kind === "prompt" && record.pid === entry.pid),
        ).toEqual([]);
      }
    }

    const useA = window.getByRole("switch", { name: `Use ${a.account.name}`, exact: true });
    await useA.focus();
    await window.keyboard.press("Space");

    await expect(useA).not.toBeChecked();
    await expect(
      window.getByRole("button", { name: `Account details for ${a.account.name}`, exact: true }),
    ).toHaveAttribute("aria-expanded", "false");

    await expect(
      window.getByRole("button", { name: `Account details for ${a.account.name}`, exact: true }),
    ).toContainText("Connected as quota-a@example.invalid · Claude Team Subscription");

    await expectPercent(a.account.name, "5-hour", 0);
    await useA.click();

    await expect(useA).toBeChecked();
    await expect(
      window.getByRole("button", { name: `Account details for ${a.account.name}`, exact: true }),
    ).toHaveAttribute("aria-expanded", "false");

    await expectPercent(a.account.name, "5-hour", 0);
    await expectPercent(a.account.name, "Weekly", 100);
    await expectPercent(b.account.name, "5-hour", 23.5);
    await expectPercent(b.account.name, "Weekly", 67);

    expect(await accountUsage(window, api.id)).toMatchObject({
      status: "not-applicable",
      subscriptionType: null,
      windows: [],
    });

    await expect(
      window.locator("#main-content").getByRole("progressbar", { includeHidden: true }),
    ).toHaveCount(0);

    await expect(window.getByText("API billing", { exact: false })).toBeVisible();
    await expect(window.getByText("Default profile", { exact: true })).toHaveCount(0);

    await window
      .getByRole("button", { name: `Account details for ${b.account.name}`, exact: true })
      .click();

    await expect(window.getByText("quota-b@example.invalid", { exact: true })).toHaveCount(1);

    expect((await accountUsage(window, b.account.id)).windows).toContainEqual({
      id: "seven_day_opus",
      label: "Weekly Opus",
      utilization: 41,
      resetsAt: null,
    });

    await expect(
      window.locator("#main-content").getByRole("progressbar", { includeHidden: true }),
    ).toHaveCount(0);

    await window
      .getByRole("button", { name: `Account details for ${b.account.name}`, exact: true })
      .click();

    await expect(
      window.locator("#main-content").getByRole("progressbar", { includeHidden: true }),
    ).toHaveCount(0);

    native(["--fixture-connect-subscription", "quota-b-refreshed@example.invalid", "pro"], b.env);
    native(["--fixture-usage", JSON.stringify({ response: quota(5, 95) })], a.env);
    native(
      [
        "--fixture-usage",
        JSON.stringify({
          response: { ...quota(81, 12), subscription_type: "pro" },
        }),
      ],
      b.env,
    );

    await refresh.click();
    await expectPercent(a.account.name, "5-hour", 5);
    await expectPercent(a.account.name, "Weekly", 95);
    await expectPercent(b.account.name, "5-hour", 81);
    await expectPercent(b.account.name, "Weekly", 12);

    await expect(
      window.getByText("quota-b-refreshed@example.invalid", { exact: true }),
    ).toBeVisible();

    await expect(window.getByText("quota-b@example.invalid", { exact: true })).toHaveCount(0);
    await expect(
      window.getByRole("button", { name: `Account details for ${b.account.name}`, exact: true }),
    ).toContainText("Connected as quota-b-refreshed@example.invalid · Claude Pro Subscription");

    for (const variant of [
      {
        name: "native reports no rate limits",
        source: {
          response: {
            subscription_type: "max",
            rate_limits_available: false,
            rate_limits: null,
          },
        },
      },
      { name: "unknown native utilization", source: { response: quota(null, null) } },
      { name: "unsupported native response", source: { response: { unsupported: true } } },
      { name: "negative percentage", source: { response: quota(-1, 20) } },
      { name: "percentage above 100", source: { response: quota(101, 20) } },
      {
        name: "non-numeric percentage",
        source: {
          response: {
            ...quota(10, 20),
            rate_limits: { five_hour: { utilization: "NaN", resets_at: null } },
          },
        },
      },
      { name: "native source failure", source: { error: "Controlled quota source unavailable" } },
    ]) {
      await test.step(variant.name, async () => {
        native(["--fixture-usage", JSON.stringify({ response: quota(5, 95) })], a.env);
        await refresh.click();
        await expectPercent(a.account.name, "5-hour", 5);
        await expectPercent(a.account.name, "Weekly", 95);
        native(["--fixture-usage", JSON.stringify(variant.source)], a.env);
        await refresh.click();

        expect(await accountUsage(window, a.account.id)).toMatchObject({
          status: "unavailable",
          windows: [],
        });

        await expect(
          window.locator("#main-content").getByRole("progressbar", { includeHidden: true }),
        ).toHaveCount(0);

        await expectPercent(b.account.name, "5-hour", 81);
        await expectPercent(b.account.name, "Weekly", 12);

        expect(await accountStatus(window, a.account.id)).toMatchObject({
          authentication: "ready",
          authKind: "subscription",
          identity: "quota-a@example.invalid",
          subscriptionType: "team",
        });
      });
    }

    await expect(
      window.getByRole("button", { name: `Account details for ${a.account.name}`, exact: true }),
    ).toContainText("Connected as quota-a@example.invalid");

    native(["--fixture-usage", JSON.stringify({ response: quota(9, 91) })], a.env);
    await refresh.click();
    await expectPercent(a.account.name, "5-hour", 9);
    await expectClosedProbes();
    const usageBeforeDisconnect = (await logs()).filter(
      (entry) =>
        entry.kind === "usage" && entry.selectors?.CLAUDE_CONFIG_DIR === a.account.configDirectory,
    ).length;

    native(["--fixture-disconnect"], a.env);
    native(["--fixture-usage", JSON.stringify({ response: quota(82, 11) })], b.env);
    await refresh.click();

    await expect(window.getByText("quota-a@example.invalid", { exact: true })).toHaveCount(0);
    expect(await accountUsage(window, a.account.id)).toMatchObject({
      status: "unavailable",
      windows: [],
    });

    await expectPercent(b.account.name, "5-hour", 82);
    await expectClosedProbes();

    expect(
      (await logs()).filter(
        (entry) =>
          entry.kind === "usage" &&
          entry.selectors?.CLAUDE_CONFIG_DIR === a.account.configDirectory,
      ),
    ).toHaveLength(usageBeforeDisconnect);

    expect((await snapshot(window)).missions).toEqual([]);
    expect((await snapshot(window)).sessions).toEqual([]);
    expect(await sessions()).toEqual([]);
    expect((await logs()).filter((entry) => entry.kind === "prompt")).toEqual([]);

    const usageProfiles = new Set(
      (await logs())
        .filter((entry) => entry.kind === "usage")
        .map((entry) => entry.selectors?.CLAUDE_CONFIG_DIR),
    );

    expect(usageProfiles).toEqual(new Set([a.account.configDirectory, b.account.configDirectory]));

    native(["--fixture-connect-subscription", "quota-a@example.invalid"], a.env);
    native(
      ["--fixture-usage", JSON.stringify({ error: "Controlled quota source unavailable" })],
      a.env,
    );

    const gate = path.join(desktop.directory, "quota-b-pending");
    const shutdownGate = path.join(desktop.directory, "quota-shutdown");
    native(["--fixture-usage", JSON.stringify({ response: quota(47, 53), gate })], b.env);

    await withCleanup(
      async () => {
        await refresh.click();
        await window.evaluate((agentAccountId) => {
          void globalThis.window.chef
            .request({ type: "agent-account-usage", agentAccountId })
            .catch(() => {});
        }, b.account.id);

        await expect.poll(() => waitingPid(`${gate}.waiting`)).toBeGreaterThan(0);

        const pendingPid = Number(await readFile(`${gate}.waiting`, "utf8"));

        expect(await alive(pendingPid)).toBe(true);
        await expect(
          window.locator("#main-content").getByRole("progressbar", { includeHidden: true }),
        ).toHaveCount(0);

        const project = await request(window, {
          type: "create-project",
          name: "Quota does not gate Runs",
          sources: [],
        });

        if (project.type !== "project-created")
          throw new Error("Expected empty quota test Project");

        await window.getByRole("link", { name: "Exit settings", exact: true }).click();
        await window.getByRole("link", { name: "New mission", exact: true }).click();
        await chooseAccount(window, a.account.name);

        await window.getByLabel("Prompt", { exact: true }).fill("Discuss the product");
        await window.getByRole("button", { name: "Start thread", exact: true }).click();

        await expect.poll(async () => (await snapshot(window)).missions.length).toBe(1);

        const mission = (await snapshot(window)).missions[0]!;

        expect(mission.agentAccountId).toBe(a.account.id);

        const history = await settledHistory(window, mission.id);

        expect(
          history.events
            .filter((event) => event.type === "message-delta")
            .map((event) => event.text)
            .join(""),
        ).toContain("Fixture streamed reply.");

        native(
          ["--fixture-usage", JSON.stringify({ response: quota(47, 53), gate: shutdownGate })],
          b.env,
        );

        await window.evaluate((agentAccountId) => {
          void globalThis.window.chef
            .request({ type: "agent-account-usage", agentAccountId })
            .catch(() => {});
        }, b.account.id);

        await expect.poll(() => waitingPid(`${shutdownGate}.waiting`)).toBeGreaterThan(0);

        const nativeSessionsBeforeShutdown = await sessions();

        await desktop.close();
        await desktop.stopDaemon();
        await expectClosedProbes();

        expect(await sessions()).toEqual(nativeSessionsBeforeShutdown);
      },
      async () => {
        await Promise.all(
          [gate, shutdownGate].map((prefix) => writeFile(`${prefix}.released`, "")),
        );
      },
    );
  });
});

test("subscription quota widget rotates through subscriptions and summarizes them on hover", async () => {
  test.skip(process.platform === "win32", "Controlled native Claude transport uses POSIX");
  test.setTimeout(120_000);

  await withDesktop(async (desktop) => {
    const { fixture, environment } = await controlledEnvironment(desktop.directory);
    const executable = path.join(fixture.binDirectory, "claude");
    const launchEnvironment = {
      ...environment,
      HOME: path.join(desktop.directory, "home"),
      CLAUDE_CONFIG_DIR: path.join(desktop.directory, "claude"),
      ANTHROPIC_CONFIG_DIR: path.join(desktop.directory, "anthropic"),
      CLAUDE_SECURESTORAGE_CONFIG_DIR: path.join(desktop.directory, "claude-secure-storage"),
    };

    await mkdir(launchEnvironment.HOME, { recursive: true });

    const native = (args: string[], profile: Record<string, string | undefined>) =>
      execFileSync(executable, args, { env: profile });

    const quota = (fiveHour: number, weekly: number) => ({
      subscription_type: "max",
      rate_limits_available: true,
      rate_limits: {
        five_hour: { utilization: fiveHour, resets_at: "2030-01-01T05:00:00Z" },
        seven_day: { utilization: weekly, resets_at: "2030-01-07T00:00:00Z" },
      },
    });

    native(["--fixture-connect-api"], launchEnvironment);
    const window = await desktop.launch(launchEnvironment);

    await desktop.resize(1440, 900);

    const widget = window.getByRole("button", { name: /^Claude usage, / });

    await expect(widget).toHaveCount(0);

    for (const [name, fiveHour, weekly] of [
      ["Work", 12, 30],
      ["Personal", 81, 40],
    ] as const) {
      const reply = await request(window, {
        type: "create-agent-account",
        harnessId: "claude",
        name,
      });

      if (reply.type === "error") throw new Error(reply.message);
      const account = (await snapshot(window)).agentAccounts.find((value) => value.name === name);

      if (!account?.configDirectory) throw new Error("Expected a private native profile");
      const env = {
        ...launchEnvironment,
        CLAUDE_CONFIG_DIR: account.configDirectory,
        ANTHROPIC_CONFIG_DIR: path.join(account.configDirectory, "anthropic"),
        CLAUDE_SECURESTORAGE_CONFIG_DIR: undefined,
      };

      native(
        ["--fixture-connect-subscription", `${name.toLowerCase()}@example.invalid`, "max"],
        env,
      );

      native(["--fixture-usage", JSON.stringify({ response: quota(fiveHour, weekly) })], env);
    }

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await window.getByRole("button", { name: "Refresh providers", exact: true }).click();

    const work = "Claude usage, Work: 5-hour 12%. Show all subscriptions.";
    const personal = "Claude usage, Personal: 5-hour 81%. Show all subscriptions.";

    await expect(widget).toHaveAccessibleName(/^Claude usage, (Work|Personal): /);

    const first = await widget.getAttribute("aria-label");
    const second = first === work ? personal : work;

    const box = await widget.boundingBox();
    const panel = await window.locator("#main-content").boundingBox();
    const viewport = await window.evaluate(() => ({
      width: globalThis.innerWidth,
      height: globalThis.innerHeight,
    }));

    if (!box || !panel) throw new Error("Expected a visible quota widget below the main panel");

    expect(box.y).toBeGreaterThanOrEqual(panel.y + panel.height);
    expect(viewport.width - (box.x + box.width)).toBeLessThan(24);
    expect(viewport.height - (box.y + box.height)).toBeLessThanOrEqual(8);

    await expect(widget).toHaveAccessibleName(second, { timeout: 25_000 });
    await expect(widget).toHaveAccessibleName(first ?? "", { timeout: 25_000 });

    await widget.hover();

    const details = window.getByRole("dialog", { name: "Claude usage" });

    await expect(details).toBeVisible();
    await expect(details.getByText("2 subscriptions", { exact: true })).toBeVisible();
    await expect(details.getByText("Closest to its limit")).toBeVisible();
    await expect(
      details
        .getByRole("region", { name: "Personal" })
        .getByRole("progressbar", { name: "5-hour" }),
    ).toHaveAttribute("aria-valuenow", "81");

    await expect(details.getByRole("heading", { name: "Work" })).toBeVisible();
    await expect(details.getByRole("heading", { name: "Personal" })).toBeVisible();
    await expect(details.getByRole("heading")).toHaveCount(3);
    await expect(details.getByText(/^Resets /).first()).toBeVisible();

    await window.mouse.move(0, 0);

    await expect(details).toBeHidden();

    await widget.focus();
    await window.keyboard.press("Enter");

    await expect(details).toBeVisible();

    await window.keyboard.press("Escape");

    await expect(details).toBeHidden();
    await expect(widget).toBeFocused();
  });
});

test("account activation persists without replacing a chosen identity or cancelling its accepted native Run", async () => {
  test.skip(process.platform === "win32", "Controlled native transport uses POSIX");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const { fixture, environment } = await controlledEnvironment(desktop.directory);
    const markerGate = path.join(desktop.directory, "activation-marker");
    const launchEnvironment = { ...environment, CHEF_FIXTURE_MARKER_GATE: markerGate };
    let window = await desktop.launch(launchEnvironment);
    const accounts = [];

    for (const name of ["Activation A", "Activation B"]) {
      const created = await request(window, {
        type: "create-agent-account",
        harnessId: "claude",
        name,
      });

      if (created.type === "error") throw new Error(created.message);
      const account = (await snapshot(window)).agentAccounts.find((value) => value.name === name)!;
      await signInNatively(window, account.id);

      accounts.push(account);
    }

    const [a, b] = accounts;

    if (!a || !b) throw new Error("Expected two owned native accounts");
    const project = await request(window, {
      type: "create-project",
      name: "Activation",
      sources: [],
    });

    if (project.type !== "project-created")
      throw new Error("Expected persisted activation Project");

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await window.getByRole("button", { name: "Refresh providers", exact: true }).click();
    const details = () =>
      window.getByRole("button", { name: `Account details for ${a.name}`, exact: true });

    const toggle = () => window.getByRole("switch", { name: `Use ${a.name}`, exact: true });
    const nativeIdentity = await accountStatus(window, a.id);
    await toggle().focus();
    await window.keyboard.press("Space");

    await expect(toggle()).not.toBeChecked();
    await expect(details()).toHaveAttribute("aria-expanded", "false");
    await expect(details()).toContainText("Connected as fixture-native@example.invalid");
    await expect(details()).toContainText("Disabled in Chef");
    await expect(
      window.locator("#main-content").getByRole("progressbar", { includeHidden: true }),
    ).toHaveCount(0);

    expect(await accountStatus(window, a.id)).toEqual(nativeIdentity);

    await details().click();

    await expect(
      window.getByRole("button", { name: `Rename ${a.name}`, exact: true }),
    ).toBeEnabled();

    await details().click();
    await window.getByRole("button", { name: "Refresh providers", exact: true }).click();

    await expect(toggle()).not.toBeChecked();

    await window.reload();

    await expect(toggle()).not.toBeChecked();

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(launchEnvironment);
    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await expect(toggle()).not.toBeChecked();
    expect((await snapshot(window)).agentAccounts.find((value) => value.id === a.id)).toEqual({
      ...a,
      enabled: false,
    });

    await window.getByRole("link", { name: "Exit settings", exact: true }).click();
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const selector = window.getByRole("button", { name: /^Model: / });

    await expect(selector).not.toHaveAccessibleName(new RegExp(a.name));

    await selector.click();
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
    await picker.getByRole("button", { name: `${a.name} (Disabled in Chef)`, exact: true }).click();

    await expect(picker.getByRole("option", { name: "Default", exact: true })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await window.keyboard.press("Escape");
    await otherClientRequest(desktop.dataDirectory, {
      type: "set-agent-account-enabled",
      agentAccountId: a.id,
      enabled: true,
    });

    await chooseAccount(window, a.name);
    const draft = window.getByLabel("Prompt", { exact: true });
    await draft.fill("Keep my chosen profile and draft");
    await otherClientRequest(desktop.dataDirectory, {
      type: "set-agent-account-enabled",
      agentAccountId: a.id,
      enabled: false,
    });

    await expect(selector).toHaveAccessibleName(`Model: ${a.name}, Default (Fixture Opus)`);
    await expect(draft).toHaveText("Keep my chosen profile and draft");
    await expect(draft).toBeEnabled();
    await expect(window.getByRole("button", { name: "Start thread", exact: true })).toBeDisabled();

    await expect(window.getByRole("link", { name: /Provider settings/i })).toBeVisible();

    await draft.fill("Edited while disabled");
    await draft.press("Enter");

    await expect(draft).toHaveText("Edited while disabled");

    const rejected = await request(window, {
      type: "start-mission",
      projectId: project.projectId,
      agentAccountId: a.id,
      mode: "checkout",
      prompt: "Must not fall back to B",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      fastMode: false,
      approvalMode: "ask",
    });

    expect(rejected).toMatchObject({
      type: "error",
      field: "account",
      message: expect.stringMatching(/disabled/i),
    });

    expect((await snapshot(window)).missions).toEqual([]);

    const marker = `ACTIVATION_${randomUUID()}`;

    await withCleanup(
      async () => {
        await otherClientRequest(desktop.dataDirectory, {
          type: "set-agent-account-enabled",
          agentAccountId: a.id,
          enabled: true,
        });

        await expect(draft).toHaveText("Edited while disabled");

        await draft.fill(`Remember marker: ${marker}`);
        await window.getByRole("button", { name: "Start thread", exact: true }).click();

        await expect
          .poll(
            async () =>
              (await readdir(desktop.directory)).filter(
                (file) => file.startsWith("activation-marker.") && file.endsWith(".waiting"),
              ).length,
          )
          .toBe(1);

        const mission = (await snapshot(window)).missions[0]!;

        expect(mission.agentAccountId).toBe(a.id);

        const running = await request(window, {
          type: "thread",
          missionId: mission.id,
          after: 0,
        });

        if (running.type !== "thread-state") throw new Error("Expected running thread");

        expect(running.events.filter((event) => event.type === "run-status").at(-1)?.status).toBe(
          "running",
        );

        await otherClientRequest(desktop.dataDirectory, {
          type: "set-agent-account-enabled",
          agentAccountId: a.id,
          enabled: false,
        });

        await expect(window.getByRole("button", { name: "Stop agent", exact: true })).toBeEnabled();

        const stillRunning = await request(window, {
          type: "thread",
          missionId: mission.id,
          after: 0,
        });

        if (stillRunning.type !== "thread-state") throw new Error("Expected accepted Run");

        expect(stillRunning.events).toEqual(running.events);

        await writeFile(`${markerGate}.released`, "");
        const history = await settledHistory(window, mission.id);

        expect(
          history.events
            .filter((event) => event.type === "message-delta")
            .map((event) => event.text)
            .join(""),
        ).toContain(marker);

        const message = window.getByLabel("Message", { exact: true });
        await message.fill("Repeat marker");

        await expect(message).toBeEnabled();
        await expect(
          window.getByRole("button", { name: "Send message", exact: true }),
        ).toBeDisabled();

        await message.press("Enter");

        await expect(message).toHaveText("Repeat marker");

        const deniedFollowup = await request(window, {
          type: "send-message",
          missionId: mission.id,
          prompt: "Must not reserve a follow-up",
          context: { mentions: [], attachmentIds: [] },
          model: null,
          effort: null,
          fastMode: false,
          approvalMode: "ask",
        });

        expect(deniedFollowup).toMatchObject({
          type: "error",
          field: "account",
          message: expect.stringMatching(/disabled/i),
        });

        expect(
          await request(window, { type: "thread", missionId: mission.id, after: 0 }),
        ).toMatchObject({
          type: "thread-state",
          mission: history.mission,
          events: history.events,
          cursor: history.cursor,
          watermark: history.watermark,
        });

        await window.getByRole("button", { name: "Enable account", exact: true }).click();

        await expect
          .poll(
            async () =>
              (await snapshot(window)).agentAccounts.find((value) => value.id === a.id)?.enabled,
          )
          .toBe(true);

        await expect(message).toHaveText("Repeat marker");
        await expect(
          window.getByRole("button", { name: "Send message", exact: true }),
        ).toBeEnabled();

        await message.press("Enter");

        await expect
          .poll(async () => {
            const reply = await request(window, {
              type: "thread",
              missionId: mission.id,
              after: 0,
            });

            return reply.type === "thread-state"
              ? reply.events.filter(
                  (event) => event.type === "run-status" && event.status === "completed",
                ).length
              : 0;
          })
          .toBe(2);

        const recovered = await settledHistory(window, mission.id);

        expect(
          recovered.events
            .filter((event) => event.type === "message-delta")
            .map((event) => event.text)
            .join(""),
        ).toContain(`Native stored marker: ${marker}`);

        expect(
          (await snapshot(window)).missions.find((value) => value.id === mission.id)
            ?.agentAccountId,
        ).toBe(a.id);

        expect(await accountStatus(window, a.id)).toEqual(nativeIdentity);
        expect((await snapshot(window)).agentAccounts.find((value) => value.id === b.id)).toEqual(
          b,
        );

        const NativeInvocation = Schema.Struct({
          kind: Schema.String,
          selectors: Schema.optional(
            Schema.Struct({ CLAUDE_CONFIG_DIR: Schema.NullOr(Schema.String) }),
          ),
        });

        const invocations = (await readFile(fixture.logFile, "utf8"))
          .split("\n")
          .filter(Boolean)
          .map((line) => Schema.decodeUnknownSync(Schema.fromJsonString(NativeInvocation))(line));

        expect(
          new Set(
            invocations
              .filter((entry) => entry.kind === "prompt")
              .map((entry) => entry.selectors?.CLAUDE_CONFIG_DIR),
          ),
        ).toEqual(new Set([a.configDirectory]));
      },
      () => writeFile(`${markerGate}.released`, ""),
    );
  });
});

test("disabling during native preflight rejects initial and follow-up reservations atomically", async () => {
  test.skip(process.platform === "win32", "Controlled native preflight uses POSIX");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const { environment, fixture } = await controlledEnvironment(desktop.directory);
    const versionGate = path.join(desktop.directory, "activation-preflight");
    const window = await desktop.launch({
      ...environment,
      CHEF_FIXTURE_CLAUDE_VERSION_GATE: versionGate,
    });

    const claude = (await snapshot(window)).agentAccounts.find(
      (value) => value.harnessId === "claude",
    )!;

    await signInNatively(window, claude.id);

    const project = await request(window, {
      type: "create-project",
      name: "Activation race",
      sources: [],
    });

    if (project.type !== "project-created") throw new Error("Expected race Project");
    const started = await request(window, {
      type: "start-mission",
      projectId: project.projectId,
      agentAccountId: claude.id,
      mode: "checkout",
      prompt: "Discuss the product",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      fastMode: false,
      approvalMode: "ask",
    });

    if (started.type !== "mission-started") throw new Error("Expected existing native Mission");
    await settledHistory(window, started.missionId);

    await withCleanup(
      async () => {
        for (const kind of ["initial", "follow-up"] as const) {
          await test.step(kind, async () => {
            await otherClientRequest(desktop.dataDirectory, {
              type: "set-agent-account-enabled",
              agentAccountId: claude.id,
              enabled: true,
            });

            const before = await snapshot(window);
            const history = await request(window, {
              type: "thread",
              missionId: started.missionId,
              after: 0,
            });

            if (history.type !== "thread-state") throw new Error("Expected durable thread");

            await forceClaudeVersionProbe(fixture);
            await writeFile(`${versionGate}.armed`, "");
            const pending = otherClientRequest(
              desktop.dataDirectory,
              kind === "initial"
                ? {
                    type: "start-mission",
                    projectId: project.projectId,
                    agentAccountId: claude.id,
                    mode: "checkout",
                    prompt: "Must not create a Mission after preflight",
                    context: { mentions: [], attachmentIds: [] },
                    model: null,
                    effort: null,
                    fastMode: false,
                    approvalMode: "ask",
                  }
                : {
                    type: "send-message",
                    missionId: started.missionId,
                    prompt: "Must not append a message after preflight",
                    context: { mentions: [], attachmentIds: [] },
                    model: null,
                    effort: null,
                    fastMode: false,
                    approvalMode: "ask",
                  },
            ).catch((cause: unknown) => ({ type: "transport-error" as const, cause }));

            await expect
              .poll(async () => readFile(`${versionGate}.waiting`, "utf8").catch(() => null))
              .toMatch(/^\d+$/);

            const disabled = await otherClientRequest(desktop.dataDirectory, {
              type: "set-agent-account-enabled",
              agentAccountId: claude.id,
              enabled: false,
            });

            expect(disabled.type).toBe("snapshot");

            await writeFile(`${versionGate}.released`, "");

            expect(await pending).toMatchObject({
              type: "error",
              field: "account",
              message: expect.stringMatching(/disabled/i),
            });

            expect((await snapshot(window)).missions).toEqual(before.missions);
            expect((await snapshot(window)).sessions).toEqual(before.sessions);
            expect(
              await request(window, { type: "thread", missionId: started.missionId, after: 0 }),
            ).toMatchObject({
              type: "thread-state",
              mission: history.mission,
              events: history.events,
              cursor: history.cursor,
              watermark: history.watermark,
            });

            await unlink(`${versionGate}.armed`);
            await unlink(`${versionGate}.released`);
            await unlink(`${versionGate}.waiting`);
          });
        }

        await otherClientRequest(desktop.dataDirectory, {
          type: "set-agent-account-enabled",
          agentAccountId: claude.id,
          enabled: true,
        });

        const recovered = await request(window, {
          type: "send-message",
          missionId: started.missionId,
          prompt: "Discuss the product",
          context: { mentions: [], attachmentIds: [] },
          model: null,
          effort: null,
          fastMode: false,
          approvalMode: "ask",
        });

        expect(recovered.type).not.toBe("error");
        await expect
          .poll(async () => {
            const history = await request(window, {
              type: "thread",
              missionId: started.missionId,
              after: 0,
            });

            return history.type === "thread-state"
              ? history.events.filter(
                  (event) => event.type === "run-status" && event.status === "completed",
                ).length
              : 0;
          })
          .toBe(2);
      },
      () => writeFile(`${versionGate}.released`, ""),
    );
  });
});
