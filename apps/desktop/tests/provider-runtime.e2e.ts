import { execFileSync } from "node:child_process";
import { chmod, copyFile, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";

type Launch = { model: string | null; effort: string | null; fastMode: boolean };

type Spawn = {
  kind: "spawn";
  executable: string;
  arguments: string[];
  launch: Launch;
  pid: number;
};

type Prompt = { kind: "prompt"; prompt: string; pid: number };

async function fixtureSpawns(logFile: string) {
  // SAFETY: the controlled fixture writes one JSON object per log line.
  const log = (await readFile(logFile, "utf8"))
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { kind: string });

  const titlePids = new Set(
    log
      .filter((entry): entry is Prompt => entry.kind === "prompt")
      .filter((entry) => entry.prompt.includes("CHEF_TITLE_REQUEST"))
      .map((entry) => entry.pid),
  );

  const all = log.filter((entry): entry is Spawn => entry.kind === "spawn");

  return {
    titles: all.filter((spawn) => titlePids.has(spawn.pid)),
    others: all.filter((spawn) => !titlePids.has(spawn.pid)),
  };
}

async function spawns(logFile: string) {
  return (await fixtureSpawns(logFile)).others;
}

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function completedRuns(window: Page, missionId: string) {
  let completed = 0;
  let cursor = 0;

  for (;;) {
    const reply = await request(window, { type: "thread", missionId, after: cursor });

    if (reply.type !== "thread-state") throw new Error("Expected thread replay");
    completed += reply.events.filter(
      (event) => event.type === "run-status" && event.status === "completed",
    ).length;

    if (reply.cursor >= reply.watermark) return completed;
    cursor = reply.cursor;
  }
}

async function openDefaultClaudeAccount(window: Page) {
  const reply = await window.evaluate(() => globalThis.window.chef.request({ type: "snapshot" }));

  if (reply.type !== "snapshot") throw new Error("Expected authoritative snapshot");
  const account = reply.snapshot.agentAccounts.find(
    (item) => item.harnessId === "claude" && item.configDirectory === null,
  );

  if (!account) throw new Error("Expected the default Claude account");
  const accountDetails = window.getByRole("button", {
    name: `Account details for ${account.name}`,
    exact: true,
  });

  if ((await accountDetails.getAttribute("aria-expanded")) !== "true") await accountDetails.click();

  await expect(accountDetails).toHaveAttribute("aria-expanded", "true");
}

test("Provider runtime and model settings reach the next Run and survive restart", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));
    const customDirectory = path.join(desktop.directory, "custom claude");
    const customBinary = path.join(customDirectory, "claude-beta");
    await mkdir(customDirectory);
    await copyFile(path.join(fixture.binDirectory, "claude"), customBinary);
    await chmod(customBinary, 0o700);
    const environment = {
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
      CHEF_FIXTURE_GATE: path.join(desktop.directory, "gate"),
    };

    let window = await desktop.launch(environment);

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await openDefaultClaudeAccount(window);

    const runtime = window.getByRole("region", { name: "Runtime", exact: true });
    const binaryPath = runtime.getByLabel("Binary path", { exact: true });
    const autoCompact = runtime.getByLabel("Auto-compact after", { exact: true });
    const launchArguments = runtime.getByLabel("Launch arguments", { exact: true });

    await autoCompact.fill("99");
    await autoCompact.press("Enter");

    await expect(autoCompact).toHaveAttribute("aria-invalid", "true");
    await expect(runtime.getByRole("alert")).toBeVisible();

    await autoCompact.fill("250000");
    await autoCompact.press("Enter");

    await expect(autoCompact).not.toHaveAttribute("aria-invalid", "true");

    await launchArguments.fill(`--chrome --append-system-prompt "be brief"`);
    await launchArguments.press("Enter");
    await binaryPath.fill(customBinary);
    await binaryPath.press("Enter");

    const models = window.getByRole("region", { name: "Models", exact: true });

    await expect(models.getByText("fixture-opus", { exact: true })).toBeVisible();
    await expect(models.getByText("Fast mode · Reasoning", { exact: true })).toBeVisible();

    await desktop.resize(1100, 600);

    expect(
      await window.evaluate(() => {
        const main = document.getElementById("main-content")!;
        const page = document.scrollingElement!;

        return {
          pageScrolls: page.scrollHeight > page.clientHeight,
          mainScrolls: main.scrollHeight > main.clientHeight,
        };
      }),
    ).toEqual({ pageScrolls: false, mainScrolls: true });

    await models.getByRole("switch", { name: "Show Fixture Opus", exact: true }).click();

    await expect(
      models.getByRole("switch", { name: "Show Fixture Opus", exact: true }),
    ).not.toBeChecked();

    await models.getByRole("button", { name: "Favorite Fixture Haiku", exact: true }).click();

    await expect(
      models.getByRole("list", { name: "Favorites", exact: true }).getByText("Fixture Haiku"),
    ).toBeVisible();

    await models.getByRole("button", { name: "Add custom model", exact: true }).click();
    await models.getByLabel("Model ID", { exact: true }).fill("fixture-opus");
    await models.getByRole("button", { name: "Add model", exact: true }).click();

    await expect(models.getByRole("alert")).toContainText("already exists");

    await models.getByLabel("Model ID", { exact: true }).fill("claude-custom-1");
    await models.getByLabel("Display name (optional)", { exact: true }).fill("My Custom");
    await models.getByRole("button", { name: "Add model", exact: true }).click();

    await expect(models.getByText("claude-custom-1", { exact: true })).toBeVisible();

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(environment);
    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await openDefaultClaudeAccount(window);

    const restored = window.getByRole("region", { name: "Runtime", exact: true });

    await expect(restored.getByLabel("Binary path", { exact: true })).toHaveValue(customBinary);
    await expect(restored.getByLabel("Auto-compact after", { exact: true })).toHaveValue("250000");
    await expect(restored.getByLabel("Launch arguments", { exact: true })).toHaveValue(
      `--chrome --append-system-prompt "be brief"`,
    );

    await expect(
      window
        .getByRole("region", { name: "Models", exact: true })
        .getByRole("list", { name: "Favorites", exact: true })
        .getByText("Fixture Haiku"),
    ).toBeVisible();

    const project = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Runtime", sources: [] }),
    );

    if (project.type !== "project-created") throw new Error("Expected a real empty Project");
    await window.getByRole("link", { name: "Exit settings", exact: true }).click();
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const picker = window.getByRole("button", { name: /^Model: / });

    await expect(picker).toHaveAccessibleName(/^Model: Claude/);

    await picker.click();
    const dialog = window.getByRole("dialog", { name: "Choose model", exact: true });
    const options = dialog.getByRole("option");

    await expect(options).toHaveCount(3);
    await expect(options.nth(0)).toHaveAccessibleName("Default (Fixture Opus)");
    await expect(options.nth(1)).toHaveAccessibleName("Fixture Haiku");
    await expect(options.nth(2)).toHaveAccessibleName("My Custom");

    await dialog.getByRole("option", { name: "Fixture Haiku", exact: true }).click();
    await window.getByLabel("Prompt", { exact: true }).fill("Use the configured runtime");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect
      .poll(async () =>
        (await spawns(fixture.logFile)).some((spawn) => spawn.arguments.includes("--model")),
      )
      .toBe(true);

    const runs = await spawns(fixture.logFile);
    const main = runs.find((spawn) => spawn.arguments.includes("--model"))!;

    expect(main.executable).toBe(customBinary);
    expect(main.arguments[main.arguments.indexOf("--model") + 1]).toBe("fixture-haiku");
    expect(main.arguments.slice(-3)).toEqual(["--chrome", "--append-system-prompt", "be brief"]);
    expect(main.arguments.join(" ")).toContain('"autoCompactWindow":250000');
  });
});

test("The provider default model and effort drive runs that keep Default", async () => {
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
    const project = await request(window, {
      type: "create-project",
      name: "Defaults",
      sources: [],
    });

    if (project.type !== "project-created") throw new Error("Expected a real empty Project");
    const claude = project.snapshot.agentAccounts.find(
      (item) => item.harnessId === "claude" && item.configDirectory === null,
    )!;

    const savedDefault = async () => {
      const reply = await request(window, { type: "snapshot" });
      const settings =
        reply.type === "snapshot"
          ? reply.snapshot.agentAccountSettings.find((item) => item.agentAccountId === claude.id)
          : undefined;

      return { model: settings?.defaultModel, effort: settings?.defaultEffort };
    };

    const launches = async () =>
      (await spawns(fixture.logFile))
        .map((spawn) => spawn.launch)
        .filter((launch) => launch.model !== null || launch.effort !== null);

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await openDefaultClaudeAccount(window);
    const defaults = window.getByRole("region", { name: "Default model", exact: true });
    const model = defaults.getByRole("combobox", { name: "Model", exact: true });
    const effort = defaults.getByRole("combobox", { name: "Effort", exact: true });

    await expect(model).toHaveText("Claude Code default (Fixture Opus)");
    await expect(effort).toHaveText("Claude Code default");

    await effort.click();
    await window.getByRole("option", { name: "High", exact: true }).click();

    await expect.poll(savedDefault).toEqual({ model: null, effort: "high" });

    await window.getByRole("link", { name: "Exit settings", exact: true }).click();
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await expect(form.getByRole("button", { name: /^Model: / })).toHaveAccessibleName(
      `Model: ${claude.name}, Default (Fixture Opus)`,
    );

    const traits = form.getByRole("button", { name: /^Model options: / });

    await expect(traits).toHaveAccessibleName("Model options: High effort, Fast mode off");

    await traits.click();

    await expect(
      window.getByRole("menuitemradio", { name: "Default (High)", exact: true }),
    ).toBeChecked();

    await window.keyboard.press("Escape");
    await form.getByLabel("Prompt", { exact: true }).fill("Use the provider default");
    await form.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);

    const missionId = decodeURIComponent(
      (await window.evaluate(() => location.hash)).split("/missions/")[1]!.split(/[/?]/)[0]!,
    );

    await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(1);
    expect(await launches()).toEqual([{ model: null, effort: "high", fastMode: false }]);

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await openDefaultClaudeAccount(window);
    await model.click();
    await window.getByRole("option", { name: "Fixture Haiku", exact: true }).click();

    await expect.poll(savedDefault).toEqual({ model: "fixture-haiku", effort: null });
    await expect(effort).toHaveCount(0);

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    const chat = window.getByRole("form", { name: "Send message", exact: true });

    await expect(chat.getByRole("button", { name: /^Model: / })).toHaveAccessibleName(
      `Model: ${claude.name}, Default (Fixture Haiku)`,
    );

    await expect(chat.getByRole("button", { name: /^Model options: / })).toHaveCount(0);

    await chat.getByLabel("Message", { exact: true }).fill("Follow the new default");
    await chat.getByLabel("Message", { exact: true }).press("Enter");

    await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(2);
    expect(await launches()).toEqual([
      { model: null, effort: "high", fastMode: false },
      { model: "fixture-haiku", effort: null, fastMode: false },
    ]);
  });
});

test("The title model setting names new Missions with its own model", async () => {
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
    const project = await request(window, {
      type: "create-project",
      name: "Titles",
      sources: [],
    });

    if (project.type !== "project-created") throw new Error("Expected a real empty Project");
    const claude = project.snapshot.agentAccounts.find(
      (item) => item.harnessId === "claude" && item.configDirectory === null,
    )!;

    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await openDefaultClaudeAccount(window);
    const defaults = window.getByRole("region", { name: "Default model", exact: true });
    const titleModel = defaults.getByRole("combobox", { name: "Title model", exact: true });

    await expect(titleModel).toHaveText("Same as default model (Fixture Opus)");

    await titleModel.click();
    await window.getByRole("option", { name: "Fixture Haiku", exact: true }).click();

    await expect
      .poll(async () => {
        const reply = await request(window, { type: "snapshot" });

        return reply.type === "snapshot"
          ? reply.snapshot.agentAccountSettings.find((item) => item.agentAccountId === claude.id)
              ?.titleModel
          : undefined;
      })
      .toBe("fixture-haiku");

    const started = await request(window, {
      type: "start-mission",
      projectId: project.projectId,
      agentAccountId: claude.id,
      mode: "checkout",
      prompt: "Name me",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      fastMode: false,
      approvalMode: "ask",
    });

    if (started.type !== "mission-started") throw new Error("Expected a started Mission");

    await expect.poll(() => completedRuns(window, started.missionId), { timeout: 20_000 }).toBe(1);

    const { titles, others } = await fixtureSpawns(fixture.logFile);

    expect(titles.map((spawn) => spawn.launch)).toEqual([
      { model: "fixture-haiku", effort: null, fastMode: false },
    ]);

    expect(others.length).toBeGreaterThan(0);
    expect(others.every((spawn) => spawn.launch.model === null)).toBe(true);

    const reply = await request(window, { type: "snapshot" });

    if (reply.type !== "snapshot") throw new Error("Expected authoritative snapshot");

    expect(reply.snapshot.missions.find((item) => item.id === started.missionId)?.name).toBe(
      "Fixture thread",
    );
  });
});

test("Model, effort and fast mode chosen per message reach each Run of the Mission", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(90_000);
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));
    const environment = {
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    };

    let window = await desktop.launch(environment);
    const project = await request(window, {
      type: "create-project",
      name: "Models",
      sources: [],
    });

    if (project.type !== "project-created") throw new Error("Expected a real empty Project");
    const account = project.snapshot.agentAccounts.find(
      (item) => item.harnessId === "claude" && item.configDirectory === null,
    );

    if (!account) throw new Error("Expected the default Claude account");
    const started = await request(window, {
      type: "start-mission",
      projectId: project.projectId,
      agentAccountId: account.id,
      mode: "checkout",
      prompt: "Think hard and fast",
      context: { mentions: [], attachmentIds: [] },
      model: "fixture-opus",
      effort: "high",
      fastMode: true,
      approvalMode: "ask",
    });

    if (started.type !== "mission-started") throw new Error("Expected a thread");
    const { missionId } = started;

    await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(1);

    expect(
      await request(window, {
        type: "send-message",
        missionId,
        prompt: "Now answer briefly",
        context: { mentions: [], attachmentIds: [] },
        model: "fixture-haiku",
        effort: "low",
        fastMode: false,
        approvalMode: "ask",
      }),
    ).toMatchObject({ type: "thread-ack" });

    await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(2);

    const runs = await spawns(fixture.logFile);
    const responses = runs.filter((spawn) => spawn.launch.model !== null);

    expect(responses.map((spawn) => spawn.launch)).toEqual([
      { model: "fixture-opus", effort: "high", fastMode: true },
      { model: "fixture-haiku", effort: "low", fastMode: false },
    ]);

    expect(responses[1]!.arguments.some((argument) => argument.startsWith("--resume="))).toBe(true);

    expect(
      runs
        .filter((spawn) => spawn.launch.model === null)
        .map((spawn) => spawn.launch)
        .every((launch) => launch.effort === null && !launch.fastMode),
    ).toBe(true);

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(environment);

    const restored = await request(window, { type: "snapshot" });

    if (restored.type !== "snapshot") throw new Error("Expected authoritative snapshot");

    expect(restored.snapshot.missions.find((mission) => mission.id === missionId)).toMatchObject({
      agentAccountId: account.id,
      model: "fixture-haiku",
      effort: "low",
      fastMode: false,
      approvalMode: "ask",
    });
  });
});

test("The composer picks provider, model, effort and fast mode, then locks the provider for follow-ups", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(180_000);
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
    const project = await request(window, {
      type: "create-project",
      name: "Composer",
      sources: [],
    });

    if (project.type !== "project-created") throw new Error("Expected a real empty Project");
    const claude = project.snapshot.agentAccounts.find(
      (item) => item.harnessId === "claude" && item.configDirectory === null,
    )!;

    const codex = project.snapshot.agentAccounts.find((item) => item.harnessId === "codex")!;
    const shot = async (name: string) => {
      await window.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
            .map((animation) => animation.finished),
        ),
      );

      await desktop.screenshot(test.info().outputPath(`${name}.png`));
    };

    const theme = async (name: "Light" | "Dark") => {
      const route = await window.evaluate(() => location.hash);
      await window.getByRole("link", { name: "Settings", exact: true }).click();
      await window.getByRole("link", { name: "Appearance", exact: true }).click();
      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name, exact: true })
        .click();

      await window.evaluate((hash) => {
        location.hash = hash;
      }, route);
    };

    const chooseOpus = async (form: Locator) => {
      const picker = form.getByRole("button", { name: /^Model: / });
      await picker.click();
      const dialog = window.getByRole("dialog", { name: "Choose model", exact: true });

      await expect(dialog.getByRole("combobox", { name: "Search models" })).toBeFocused();

      await dialog.getByRole("option", { name: "Fixture Opus", exact: true }).click();

      await expect(dialog).toHaveCount(0);
      await expect(picker).toBeFocused();
      await expect(picker).toHaveAccessibleName(`Model: ${claude.name}, Fixture Opus`);
    };

    await desktop.resize(1280, 860);
    await theme("Light");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });
    const picker = form.getByRole("button", { name: /^Model: / });
    const traits = form.getByRole("button", { name: /^Model options: / });

    await expect(picker).toHaveAccessibleName(`Model: ${claude.name}, Default (Fixture Opus)`);
    await expect(traits).toHaveAccessibleName("Model options: Default effort, Fast mode off");

    await shot("composer-new-mission-light");

    await picker.click();
    const dialog = window.getByRole("dialog", { name: "Choose model", exact: true });

    await expect(dialog.getByRole("option", { name: "Fixture Opus", exact: true })).toBeVisible();

    await dialog.getByRole("button", { name: "Favorite Fixture Opus", exact: true }).click();

    await expect
      .poll(async () => {
        const reply = await request(window, { type: "snapshot" });

        return reply.type === "snapshot"
          ? reply.snapshot.agentAccountSettings
              .find((item) => item.agentAccountId === claude.id)
              ?.models.find((model) => model.id === "fixture-opus")?.favorite
          : undefined;
      })
      .toBe(true);

    await dialog.getByRole("button", { name: "Favorites", exact: true }).click();

    await expect(dialog.getByRole("option", { name: "Fixture Opus", exact: true })).toBeVisible();

    await shot("composer-model-picker-light");
    await window.keyboard.press("Escape");

    await expect(dialog).toHaveCount(0);

    await chooseOpus(form);

    await expect(traits).toHaveAccessibleName("Model options: Default effort, Fast mode off");

    await traits.click();
    await window.getByRole("menuitemradio", { name: "High", exact: true }).click();
    await traits.click();

    await expect(window.getByRole("menuitemradio", { name: "High", exact: true })).toBeChecked();

    await shot("composer-traits-menu-light");
    await window.getByRole("menuitemradio", { name: "On", exact: true }).click();

    await expect(traits).toHaveAccessibleName("Model options: High effort, Fast mode on");
    await expect(traits).toHaveText("High · Fast");

    await form.getByLabel("Prompt", { exact: true }).fill("Plan the composer work");
    await form.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);

    const started = await request(window, { type: "snapshot" });

    if (started.type !== "snapshot") throw new Error("Expected authoritative snapshot");
    const missionId = started.snapshot.missions[0]!.id;

    expect(started.snapshot.missions[0]).toMatchObject({ agentAccountId: claude.id });

    await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(1);

    const chat = window.getByRole("form", { name: "Send message", exact: true });
    const followUp = chat.getByRole("button", { name: /^Model: / });
    const followUpTraits = chat.getByRole("button", { name: /^Model options: / });

    await expect(followUp).toHaveAccessibleName(`Model: ${claude.name}, Fixture Opus`);
    await expect(followUpTraits).toHaveAccessibleName("Model options: High effort, Fast mode on");

    await followUp.click();

    await expect(
      dialog.getByRole("button", {
        name: `${codex.name} (Locked to this mission)`,
        exact: true,
      }),
    ).toHaveAttribute("aria-disabled", "true");

    await dialog.getByRole("combobox", { name: "Search models" }).fill("haiku");
    await window.keyboard.press("Enter");

    await expect(followUp).toHaveAccessibleName(`Model: ${claude.name}, Fixture Haiku`);
    await expect(followUpTraits).toHaveCount(0);

    await chat.getByLabel("Message", { exact: true }).fill("fixture:wait Keep going");
    await chat.getByLabel("Message", { exact: true }).press("Enter");
    const stop = chat.getByRole("button", { name: "Stop agent", exact: true });

    await expect(stop).toBeEnabled();
    await expect(chat.getByRole("button", { name: "Send message", exact: true })).toHaveCount(0);

    await expect
      .poll(async () =>
        (await spawns(fixture.logFile))
          .filter((spawn) => spawn.launch.model !== null)
          .map((spawn) => spawn.launch),
      )
      .toEqual([
        { model: "fixture-opus", effort: "high", fastMode: true },
        { model: "fixture-haiku", effort: null, fastMode: false },
      ]);

    await shot("composer-follow-up-running-light");
    await theme("Dark");

    await expect(stop).toBeEnabled();

    await shot("composer-follow-up-running-dark");
    await desktop.resize(720, 640);

    await expect(stop).toBeInViewport();

    await shot("composer-follow-up-running-narrow-dark");
    await window.evaluate(() => {
      location.hash = "/";
    });

    await expect(picker).toHaveAccessibleName(`Model: ${claude.name}, Default (Fixture Opus)`);

    await shot("composer-new-mission-narrow-dark");
    await desktop.resize(1280, 860);
    await shot("composer-new-mission-dark");
    await picker.click();

    await expect(dialog.getByRole("option", { name: "Fixture Opus", exact: true })).toBeVisible();

    await shot("composer-model-picker-dark");
    await desktop.resize(720, 640);
    await shot("composer-model-picker-narrow-dark");
    await window.keyboard.press("Escape");
    await desktop.resize(1280, 860);
    await chooseOpus(form);
    await traits.click();

    await expect(window.getByRole("menuitemradio", { name: "Default", exact: true })).toBeChecked();

    await shot("composer-traits-menu-dark");
    await window.keyboard.press("Escape");
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    await stop.click();

    await expect(window.getByRole("status").filter({ hasText: /^Agent stopped$/ })).toBeVisible();
    await expect(chat.getByRole("button", { name: "Send message", exact: true })).toBeVisible();
  });
});

test("Attachments and file references reach the Run, round-trip in the transcript and stay owned by their Mission", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(90_000);
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));
    const repository = path.join(desktop.directory, "projects", "pantry");
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", repository, ...args], {
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
          ),
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_SYSTEM: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
        },
      });

    await mkdir(path.join(repository, "src"), { recursive: true });
    git("init", "--initial-branch=main");
    await writeFile(path.join(repository, "src", "stock.ts"), "export const flour = 2;\n");
    await mkdir(path.join(repository, ".claude", "skills", "stocktake"), { recursive: true });
    await writeFile(
      path.join(repository, ".claude", "skills", "stocktake", "SKILL.md"),
      "---\nname: stocktake\ndescription: Count the pantry\n---\nCount every shelf twice.\n",
    );

    git("add", ".");
    git(
      "-c",
      "user.name=Chef test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      "Fixture",
    );

    const window = await desktop.launch({
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    });

    const created = await request(window, {
      type: "create-project",
      name: "Pantry",
      sources: [{ type: "local", path: repository }],
    });

    if (created.type !== "project-created") throw new Error("Expected a Project");
    const project = created.snapshot.projects.find((item) => item.id === created.projectId);
    const account = created.snapshot.agentAccounts.find(
      (item) => item.harnessId === "claude" && item.configDirectory === null,
    );

    const pantry = project?.repositories[0];

    if (!pantry || !account) throw new Error("Expected a repository and the default account");
    const pixel =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

    const notes = Buffer.from("Restock rye\n").toString("base64");
    const image = await request(window, {
      type: "stage-attachment",
      name: "shelf.png",
      mediaType: "image/png",
      data: pixel,
    });

    const text = await request(window, {
      type: "stage-attachment",
      name: "notes.txt",
      mediaType: "text/plain",
      data: notes,
    });

    if (image.type !== "attachment-staged" || text.type !== "attachment-staged")
      throw new Error("Expected staged attachments");

    expect(image.attachment).toMatchObject({
      name: "shelf.png",
      mediaType: "image/png",
      size: Buffer.from(pixel, "base64").length,
    });

    const prompt = "Update @stock.ts using /stocktake, then tell me what to restock";
    const fileStart = prompt.indexOf("@stock.ts");
    const skillStart = prompt.indexOf("/stocktake");
    const mentions = [
      {
        start: fileStart,
        end: fileStart + "@stock.ts".length,
        target: { type: "file" as const, repositoryId: pantry.id, path: "src/stock.ts" },
      },
      {
        start: skillStart,
        end: skillStart + "/stocktake".length,
        target: { type: "skill" as const, name: "stocktake" },
      },
    ];

    const started = await request(window, {
      type: "start-mission",
      projectId: created.projectId,
      agentAccountId: account.id,
      mode: "checkout",
      prompt,
      context: { mentions, attachmentIds: [image.attachment.id, text.attachment.id] },
      model: null,
      effort: null,
      fastMode: false,
      approvalMode: "ask",
    });

    if (started.type !== "mission-started") throw new Error("Expected a thread");
    const { missionId } = started;

    await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(1);

    const replay = await request(window, { type: "thread", missionId });

    if (replay.type !== "thread-state") throw new Error("Expected thread replay");

    expect(
      replay.events.find((event) => event.type === "message-start" && event.role === "user"),
    ).toMatchObject({
      context: { mentions, attachments: [image.attachment, text.attachment] },
    });

    const workspace = replay.mission.workspaces.find((item) => item.repositoryId === pantry.id);

    if (!workspace) throw new Error("Expected the referenced Repository workspace");
    // SAFETY: the controlled fixture writes one JSON object per log line.
    const [response] = (await readFile(fixture.logFile, "utf8"))
      .split("\n")
      .filter(Boolean)
      .map(
        (line) =>
          JSON.parse(line) as {
            kind: string;
            prompt?: string;
            images?: Array<{ mediaType: string; data: string }>;
          },
      )
      .filter((entry) => entry.kind === "prompt" && !entry.prompt?.includes("CHEF_TITLE_REQUEST"));

    expect(response?.images).toEqual([{ mediaType: "image/png", data: pixel }]);
    expect(response?.prompt).toContain(`\n\nUser prompt:\n${prompt}`);
    expect(response?.prompt).toContain(
      `Mentions in the user prompt, by their exact text:\n- "@stock.ts" means the file ${path.join(workspace.workspacePath, "src", "stock.ts")} (Repository ${pantry.name})\n- "/stocktake" means the Repository skill "stocktake": before answering, follow it (included below); its files are in ${path.join(pantry.repositoryPath, ".claude", "skills", "stocktake")}.`,
    );

    const attachedPath = response?.prompt
      ?.split("\n")
      .find((line) => line.endsWith("(notes.txt, text/plain, 12 bytes)"))
      ?.match(/^- (\/\S+\/notes\.txt) /)?.[1];

    if (!attachedPath) throw new Error("Expected the text attachment's absolute path");

    expect(await readFile(attachedPath, "utf8")).toBe("Restock rye\n");
    expect(response?.prompt).toContain("Attached images, included with this message: shelf.png");
    expect(response?.prompt).toContain(
      '<skill name="stocktake">\n---\nname: stocktake\ndescription: Count the pantry\n---\nCount every shelf twice.\n\n</skill>',
    );

    expect(
      await request(window, {
        type: "attachment-content",
        missionId,
        attachmentId: image.attachment.id,
      }),
    ).toMatchObject({ type: "attachment-content", attachment: image.attachment, data: pixel });

    const other = await request(window, {
      type: "start-mission",
      projectId: created.projectId,
      agentAccountId: account.id,
      mode: "checkout",
      prompt: "Discuss the product",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      fastMode: false,
      approvalMode: "ask",
    });

    if (other.type !== "mission-started") throw new Error("Expected a second thread");

    expect(
      await request(window, {
        type: "attachment-content",
        missionId: other.missionId,
        attachmentId: image.attachment.id,
      }),
    ).toMatchObject({ type: "error", field: "attachment" });

    await expect.poll(() => completedRuns(window, other.missionId), { timeout: 20_000 }).toBe(1);

    expect(
      await request(window, {
        type: "send-message",
        missionId: other.missionId,
        prompt: "Reuse the shelf photo",
        context: { mentions: [], attachmentIds: [text.attachment.id] },
        model: null,
        effort: null,
        fastMode: false,
        approvalMode: "ask",
      }),
    ).toMatchObject({ type: "error", field: "attachment" });
  });
});
