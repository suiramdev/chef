import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { openFooterLink } from "./desktop-fixture";
import { chooseEffort, chefAccount, fixtureModel, withModelDesktop } from "./model-fixture";
import {
  fixtureAgentPath,
  images,
  isResumed,
  lastUserText,
  type ModelDefinition,
  type ModelRequest,
  type ModelServer,
} from "./model-server";

const haiku: ModelDefinition = { id: "fixture-haiku", name: "Fixture Haiku" };
const models = [fixtureModel, haiku];

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function completedRuns(window: Page, missionId: string) {
  let completed = 0;
  let cursor = 0;

  for (;;) {
    const reply = await request(window, {
      type: "thread",
      missionId,
      after: cursor,
    });

    if (reply.type !== "thread-state") throw new Error("Expected thread replay");
    completed += reply.events.filter(
      (event) => event.type === "run-status" && event.status === "completed",
    ).length;

    if (reply.cursor >= reply.watermark) return completed;
    cursor = reply.cursor;
  }
}

function sent(server: ModelServer, ...prompts: string[]) {
  return server
    .conversationRequests()
    .filter((item) => prompts.some((prompt) => lastUserText(item).includes(prompt)))
    .map((item) => ({ model: item.model, effort: item.reasoningEffort }));
}

const modelPages = {
  models: { hash: "/settings/models", heading: "Models", region: "Model order" },
  available: { hash: "/settings/models/available", heading: "Available models", region: "Models" },
} as const;

async function openModelSettings(window: Page, page: keyof typeof modelPages) {
  const { hash, heading, region } = modelPages[page];

  await window.evaluate((value) => {
    location.hash = value;
  }, hash);

  await expect(window.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  await expect(window.getByRole("region", { name: region, exact: true })).toBeVisible({
    timeout: 20_000,
  });
}

test("Provider model settings reach the next Run and survive restart", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(
    async (desktop, fixture) => {
      let { window } = await fixture.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });
      await openModelSettings(window, "available");

      const settings = window.getByRole("region", {
        name: "Models",
        exact: true,
      });

      await expect(settings.getByText("opencode/fixture-opus", { exact: true })).toBeVisible({
        timeout: 20_000,
      });

      await expect(settings.getByText("Reasoning", { exact: true })).toBeVisible();

      await desktop.resize(1100, 420);

      await expect
        .poll(() =>
          settings.evaluate((element) => {
            const main = document.getElementById("main-content")!;
            const page = document.scrollingElement!;
            const owners: Element[] = [];

            for (let parent = element.parentElement; parent; parent = parent.parentElement) {
              if (
                parent.scrollHeight > parent.clientHeight + 1 &&
                /^(auto|scroll)$/.test(getComputedStyle(parent).overflowY)
              )
                owners.push(parent);
            }

            return {
              pageScrolls: page.scrollHeight > page.clientHeight,
              mainScrolls: owners.length === 1 && main.contains(owners[0]!),
            };
          }),
        )
        .toEqual({ pageScrolls: false, mainScrolls: true });

      await settings.getByRole("switch", { name: "Show Fixture Opus", exact: true }).click();

      await expect(
        settings.getByRole("switch", {
          name: "Show Fixture Opus",
          exact: true,
        }),
      ).not.toBeChecked();

      await settings.getByRole("button", { name: "Favorite Fixture Haiku", exact: true }).click();

      await expect(
        settings.getByRole("list", { name: "Favorites", exact: true }).getByText("Fixture Haiku"),
      ).toBeVisible();

      await settings.getByRole("button", { name: "Add custom model", exact: true }).click();
      await settings.getByLabel("Model ID", { exact: true }).fill("opencode/fixture-opus");
      await settings.getByRole("button", { name: "Add model", exact: true }).click();

      await expect(settings.getByRole("alert")).toContainText("already exists");

      await settings.getByLabel("Model ID", { exact: true }).fill("opencode/custom-1");
      await settings.getByLabel("Display name (optional)", { exact: true }).fill("My Custom");
      await settings.getByRole("button", { name: "Add model", exact: true }).click();

      await expect(settings.getByText("opencode/custom-1", { exact: true })).toBeVisible();

      await desktop.close();
      await desktop.stopDaemon();
      window = await desktop.launch();
      await openModelSettings(window, "available");

      await expect(
        window
          .getByRole("region", { name: "Models", exact: true })
          .getByRole("list", { name: "Favorites", exact: true })
          .getByText("Fixture Haiku"),
      ).toBeVisible();

      const project = await window.evaluate(() =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Runtime",
          sources: [],
        }),
      );

      if (project.type !== "project-created") throw new Error("Expected a real empty Project");
      await window.getByRole("link", { name: "Exit settings", exact: true }).click();
      await window.getByRole("link", { name: "New mission", exact: true }).click();
      const picker = window.getByRole("button", { name: /^Model: / });

      await expect(picker).toHaveAccessibleName(/^Model: OpenCode/);

      await picker.click();
      const dialog = window.getByRole("dialog", {
        name: "Choose model",
        exact: true,
      });

      const options = dialog.getByRole("option");

      await expect(options).toHaveCount(2);
      await expect(options.nth(0)).toHaveAccessibleName("Default (Fixture Opus)");
      await expect(options.nth(1)).toHaveAccessibleName("Fixture Haiku");

      const search = dialog.getByRole("combobox", { name: "Search models" });

      await search.fill("custom");

      await expect(options).toHaveCount(1);
      await expect(options.first()).toHaveAccessibleName("My Custom");

      await search.fill("");
      await dialog.getByRole("option", { name: "Fixture Haiku", exact: true }).click();
      await window.getByLabel("Prompt", { exact: true }).fill("Use the configured runtime");
      await window.getByRole("button", { name: "Start mission", exact: true }).click();

      await expect
        .poll(() => sent(fixture.server, "Use the configured runtime").map((item) => item.model))
        .toEqual(["fixture-haiku"]);
    },
    { models },
  );
});

test("The provider default model and effort drive runs that keep Default", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(
    async (desktop, fixture) => {
      const window = await desktop.launch();
      const account = await chefAccount(window, null);

      await window.emulateMedia({ reducedMotion: "reduce" });
      const project = await request(window, {
        type: "create-project",
        name: "Defaults",
        sources: [],
      });

      if (project.type !== "project-created") throw new Error("Expected a real empty Project");

      const savedDefault = async () => {
        const reply = await request(window, { type: "snapshot" });
        const settings =
          reply.type === "snapshot"
            ? reply.snapshot.agentAccountSettings.find((item) => item.agentAccountId === account.id)
            : undefined;

        return {
          model: settings?.defaultModel,
          effort: settings?.defaultEffort,
        };
      };

      await openModelSettings(window, "models");
      const order = window.getByRole("region", { name: "Model order", exact: true });
      const rows = order.getByRole("listitem");
      const effort = order.getByRole("combobox", { name: "Effort for Fixture Opus", exact: true });

      await expect(rows).toHaveCount(0);

      await order.getByRole("button", { name: "Model: Choose a first model", exact: true }).click();
      await window.getByRole("option", { name: "Fixture Opus", exact: true }).click();

      await expect.poll(savedDefault).toEqual({ model: "opencode/fixture-opus", effort: null });

      await expect(effort).toHaveText("Default");
      await expect(rows.first()).toContainText("In use");

      await effort.click();
      await window.getByRole("option", { name: "High", exact: true }).click();

      await expect.poll(savedDefault).toEqual({ model: "opencode/fixture-opus", effort: "high" });

      await window.getByRole("link", { name: "Exit settings", exact: true }).click();
      await window.getByRole("link", { name: "New mission", exact: true }).click();
      const form = window.getByRole("form", {
        name: "New mission",
        exact: true,
      });

      await expect(form.getByRole("button", { name: /^Model: / })).toHaveAccessibleName(
        "Model: OpenCode, Default (Fixture Opus)",
      );

      const trigger = form.getByRole("button", { name: /^Model: / });

      await expect(trigger).toHaveAccessibleDescription("High");

      await trigger.click();

      await expect(window.getByRole("button", { name: "Effort High", exact: true })).toBeVisible();

      await window.keyboard.press("Escape");
      await form.getByLabel("Prompt", { exact: true }).fill("Use the provider default");
      await form.getByRole("button", { name: "Start mission", exact: true }).click();

      await expect(window).toHaveURL(/#\/missions\//);

      const missionId = decodeURIComponent(
        (await window.evaluate(() => location.hash)).split("/missions/")[1]!.split(/[/?]/)[0]!,
      );

      await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(1);
      expect(sent(fixture.server, "Use the provider default")).toEqual([
        { model: "fixture-opus", effort: "high" },
      ]);

      await openModelSettings(window, "models");
      await order.getByRole("button", { name: "Model: Add fallback model", exact: true }).click();
      await window.getByRole("option", { name: "Fixture Haiku", exact: true }).click();

      await expect(rows).toHaveCount(2);

      await order
        .getByRole("button", { name: "More actions for Fixture Haiku", exact: true })
        .click();

      await window.getByRole("menuitem", { name: "Use first", exact: true }).click();

      await expect.poll(savedDefault).toEqual({ model: "opencode/fixture-haiku", effort: null });
      await expect(rows).toContainText(["Fixture Haiku", "Fixture Opus"]);

      await window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, missionId);

      const chat = window.getByRole("form", {
        name: "Send message",
        exact: true,
      });

      await expect(chat.getByRole("button", { name: /^Model: / })).toHaveAccessibleName(
        "Model: OpenCode, Default (Fixture Haiku)",
      );

      await expect(chat.getByRole("button", { name: /^Model: / })).toHaveAccessibleDescription("");

      await chat.getByLabel("Message", { exact: true }).fill("Follow the new default");
      await chat.getByLabel("Message", { exact: true }).press("Enter");

      await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(2);
      expect(sent(fixture.server, "Use the provider default", "Follow the new default")).toEqual([
        { model: "fixture-opus", effort: "high" },
        { model: "fixture-haiku", effort: null },
      ]);
    },
    { models },
  );
});

test("The title model setting names new Missions with its own model", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(
    async (desktop, fixture) => {
      const { window, account } = await fixture.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });
      const project = await request(window, {
        type: "create-project",
        name: "Titles",
        sources: [],
      });

      if (project.type !== "project-created") throw new Error("Expected a real empty Project");

      await openModelSettings(window, "models");
      const titleModel = window.getByRole("button", { name: /^Title model / });

      await expect(titleModel).toHaveAccessibleName(
        "Title model Model: OpenCode, Same as first model (Fixture Opus)",
      );

      const picker = window.getByRole("dialog", { name: "Choose model", exact: true });

      await titleModel.click();
      await picker.getByRole("button", { name: "Add models", exact: true }).click();

      for (const name of ["Fixture Opus", "Fixture Haiku"]) {
        await window.getByRole("button", { name: `Favorite ${name}`, exact: true }).click();

        await expect(
          window.getByRole("list", { name: "Favorites", exact: true }).getByText(name),
        ).toBeVisible();
      }

      await openModelSettings(window, "models");
      await titleModel.click();

      const choices = picker.getByRole("option");

      await expect(choices).toHaveText([
        /Same as first model/,
        /Fixture OpusOpenCode/,
        /Fixture HaikuOpenCode/,
      ]);

      const handle = await picker.locator('[data-slot="model-picker-handle"]').last().boundingBox();

      const target = await choices.nth(1).boundingBox();

      if (!handle || !target) throw new Error("Expected two reorderable favorites");
      await window.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await window.mouse.down();
      await window.mouse.move(handle.x + handle.width / 2, target.y + 4, { steps: 12 });

      await expect(choices).toHaveText([
        /Same as first model/,
        /Fixture HaikuOpenCode/,
        /Fixture OpusOpenCode/,
      ]);

      await window.mouse.up();

      await expect
        .poll(async () => {
          const reply = await request(window, { type: "snapshot" });

          return reply.type === "snapshot"
            ? reply.snapshot.agentAccountSettings
                .find((item) => item.agentAccountId === account.id)
                ?.models.filter((model) => model.favorite)
                .map((model) => model.id)
            : undefined;
        })
        .toEqual(["opencode/fixture-haiku", "opencode/fixture-opus"]);

      await expect(choices).toHaveText([
        /Same as first model/,
        /Fixture HaikuOpenCode/,
        /Fixture OpusOpenCode/,
      ]);

      await desktop.screenshot(test.info().outputPath("title-model-favorites.png"));
      await picker.getByRole("option", { name: "Fixture Haiku", exact: true }).click();

      await expect
        .poll(async () => {
          const reply = await request(window, { type: "snapshot" });

          return reply.type === "snapshot"
            ? reply.snapshot.agentAccountSettings.find((item) => item.agentAccountId === account.id)
                ?.titleModel
            : undefined;
        })
        .toBe("opencode/fixture-haiku");

      const started = await request(window, {
        type: "start-mission",
        projectId: project.projectId,
        agentAccountId: account.id,
        mode: "checkout",
        prompt: "Name me",
        context: { mentions: [], attachmentIds: [] },
        model: null,
        effort: null,
        approvalMode: "ask",
      });

      if (started.type !== "mission-started") throw new Error("Expected a started Mission");

      await expect
        .poll(() => completedRuns(window, started.missionId), {
          timeout: 20_000,
        })
        .toBe(1);

      expect(
        fixture.server.requests.filter((item) => item.kind === "title").map((item) => item.model),
      ).toEqual(["fixture-haiku"]);

      expect(sent(fixture.server, "Name me").map((item) => item.model)).toEqual(["fixture-opus"]);

      const reply = await request(window, { type: "snapshot" });

      if (reply.type !== "snapshot") throw new Error("Expected authoritative snapshot");

      expect(reply.snapshot.missions.find((item) => item.id === started.missionId)?.name).toBe(
        "Fixture conversation",
      );
    },
    { models },
  );
});

test("The exploration model setting runs only the sub-agents that read", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(
    async (desktop, fixture) => {
      const { window, account } = await fixture.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });
      await openModelSettings(window, "models");
      const exploration = window.getByRole("button", { name: /^Exploration model / });

      await expect(exploration).toHaveAccessibleName(/Same as the agent/);

      await exploration.click();
      await window
        .getByRole("dialog", { name: "Choose model", exact: true })
        .getByRole("option", { name: "Fixture Haiku", exact: true })
        .click();

      await expect(exploration).toHaveAccessibleName(/Fixture Haiku/);

      await expect(window.getByRole("dialog", { name: "Choose model" })).toHaveCount(0);

      await desktop.screenshot(test.info().outputPath("exploration-model.png"));

      const project = await request(window, {
        type: "create-project",
        name: "Exploration",
        sources: [],
      });

      if (project.type !== "project-created") throw new Error("Expected a real empty Project");

      const asked = (tag: string) => (item: ModelRequest) =>
        item.kind === "conversation" && lastUserText(item).includes(tag);

      fixture.server.script(asked("[task:find]"), () => ({ text: "On the top shelf." }));
      fixture.server.script(asked("[task:move]"), () => ({ text: "Moved." }));
      fixture.server.script(asked("Tidy the salt"), (_request, step) =>
        step === 0
          ? {
              toolCall: {
                name: "run_subagents",
                arguments: {
                  tasks: [
                    { task: "Find the salt. [task:find]", readOnly: true },
                    { task: "Move the salt. [task:move]", readOnly: false },
                  ],
                },
              },
            }
          : { text: "Tidied." },
      );

      const started = await request(window, {
        type: "start-mission",
        projectId: project.projectId,
        agentAccountId: account.id,
        mode: "checkout",
        prompt: "Tidy the salt",
        context: { mentions: [], attachmentIds: [] },
        model: null,
        effort: null,
        approvalMode: "auto",
      });

      if (started.type !== "mission-started") throw new Error("Expected a started Mission");

      await expect
        .poll(() => completedRuns(window, started.missionId), { timeout: 20_000 })
        .toBe(3);

      const used = (tag: string) =>
        fixture.server.requests.filter(asked(tag)).map((item) => item.model);

      expect(used("[task:find]")).toEqual(["fixture-haiku"]);
      expect(used("[task:move]")).toEqual(["fixture-opus"]);
      expect(new Set(used("Tidy the salt"))).toEqual(new Set(["fixture-opus"]));

      await openModelSettings(window, "models");
      await exploration.click();
      await window
        .getByRole("dialog", { name: "Choose model", exact: true })
        .getByRole("option", { name: /^Same as the agent/ })
        .click();

      await expect(exploration).toHaveAccessibleName(/Same as the agent/);

      const reply = await request(window, { type: "snapshot" });

      if (reply.type !== "snapshot") throw new Error("Expected authoritative snapshot");

      expect(
        reply.snapshot.agentAccountSettings.find((item) => item.agentAccountId === account.id)
          ?.explorationModel,
      ).toBeUndefined();
    },
    { models },
  );
});

test("Model and effort chosen per message reach each Run of the Mission", async () => {
  test.setTimeout(90_000);
  await withModelDesktop(
    async (desktop, fixture) => {
      let window = await desktop.launch();
      const account = await chefAccount(window, null);
      const project = await request(window, {
        type: "create-project",
        name: "Models",
        sources: [],
      });

      if (project.type !== "project-created") throw new Error("Expected a real empty Project");
      const started = await request(window, {
        type: "start-mission",
        projectId: project.projectId,
        agentAccountId: account.id,
        mode: "checkout",
        prompt: "Think hard and fast",
        context: { mentions: [], attachmentIds: [] },
        model: "opencode/fixture-opus",
        effort: "high",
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
          model: "opencode/fixture-haiku",
          effort: "low",
          approvalMode: "ask",
        }),
      ).toMatchObject({ type: "thread-ack" });

      await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(2);

      expect(sent(fixture.server, "Think hard and fast", "Now answer briefly")).toEqual([
        { model: "fixture-opus", effort: "high" },
        { model: "fixture-haiku", effort: "low" },
      ]);

      const followUp = fixture.server
        .conversationRequests()
        .find((item) => lastUserText(item).includes("Now answer briefly"));

      expect(followUp && isResumed(followUp)).toBe(true);

      await desktop.close();
      await desktop.stopDaemon();
      window = await desktop.launch();

      const restored = await request(window, { type: "snapshot" });

      if (restored.type !== "snapshot") throw new Error("Expected authoritative snapshot");

      expect(restored.snapshot.missions.find((mission) => mission.id === missionId)).toMatchObject({
        agentAccountId: account.id,
        model: "opencode/fixture-haiku",
        effort: "low",
        approvalMode: "ask",
      });
    },
    { models: [fixtureModel, { ...haiku, reasoning: true }] },
  );
});

test("A reasoning model's minimal and off effort persist and reach each Run", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(
    async (desktop, fixture) => {
      const window = await desktop.launch();
      const account = await chefAccount(window, null);

      await window.emulateMedia({ reducedMotion: "reduce" });
      const project = await request(window, {
        type: "create-project",
        name: "Effort",
        sources: [],
      });

      if (project.type !== "project-created") throw new Error("Expected a real empty Project");

      const savedDefault = async () => {
        const reply = await request(window, { type: "snapshot" });
        const settings =
          reply.type === "snapshot"
            ? reply.snapshot.agentAccountSettings.find((item) => item.agentAccountId === account.id)
            : undefined;

        return { model: settings?.defaultModel, effort: settings?.defaultEffort };
      };

      await openModelSettings(window, "models");
      const order = window.getByRole("region", { name: "Model order", exact: true });

      await order.getByRole("button", { name: "Model: Choose a first model", exact: true }).click();
      await window.getByRole("option", { name: "Fixture Opus", exact: true }).click();

      await expect.poll(savedDefault).toEqual({ model: "opencode/fixture-opus", effort: null });

      const effort = order.getByRole("combobox", { name: "Effort for Fixture Opus", exact: true });

      await effort.click();

      await expect(window.getByRole("option", { name: "Minimal", exact: true })).toBeVisible();

      await window.getByRole("option", { name: "Minimal", exact: true }).click();

      await expect
        .poll(savedDefault)
        .toEqual({ model: "opencode/fixture-opus", effort: "minimal" });

      await window.getByRole("link", { name: "Exit settings", exact: true }).click();
      await window.getByRole("link", { name: "New mission", exact: true }).click();
      const form = window.getByRole("form", { name: "New mission", exact: true });

      await expect(form.getByRole("button", { name: /^Model: / })).toHaveAccessibleDescription(
        "Minimal",
      );

      await form.getByLabel("Prompt", { exact: true }).fill("Use the default effort");
      await form.getByRole("button", { name: "Start mission", exact: true }).click();

      await expect(window).toHaveURL(/#\/missions\//);

      const missionId = decodeURIComponent(
        (await window.evaluate(() => location.hash)).split("/missions/")[1]!.split(/[/?]/)[0]!,
      );

      await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(1);
      expect(sent(fixture.server, "Use the default effort")).toEqual([
        { model: "fixture-opus", effort: "minimal" },
      ]);

      expect(
        await request(window, {
          type: "send-message",
          missionId,
          prompt: "Stop thinking",
          context: { mentions: [], attachmentIds: [] },
          model: "opencode/fixture-opus",
          effort: "off",
          approvalMode: "ask",
        }),
      ).toMatchObject({ type: "thread-ack" });

      await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(2);

      const restored = await request(window, { type: "snapshot" });

      if (restored.type !== "snapshot") throw new Error("Expected authoritative snapshot");

      expect(restored.snapshot.missions.find((mission) => mission.id === missionId)).toMatchObject({
        model: "opencode/fixture-opus",
        effort: "off",
      });
    },
    { models: [fixtureModel] },
  );
});

test("The composer picks model and effort, then locks the provider for follow-ups", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(
    async (desktop, fixture) => {
      const { window, account } = await fixture.launch();
      const hanging = fixture.server.script("Keep going", () => ({
        chunks: ["Working on it"],
        end: "hangUntilAborted",
      }));

      await window.emulateMedia({ reducedMotion: "reduce" });
      const project = await request(window, {
        type: "create-project",
        name: "Composer",
        sources: [],
      });

      if (project.type !== "project-created") throw new Error("Expected a real empty Project");

      const shot = async (name: string) => {
        await window.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter(
                (animation) =>
                  animation.timeline instanceof DocumentTimeline &&
                  animation.effect?.getTiming().iterations !== Infinity,
              )
              // SAFETY: a resize can cancel an in-flight transition; a cancelled animation has settled for the screenshot.
              .map((animation) => animation.finished.catch(() => undefined)),
          ),
        );

        await desktop.screenshot(test.info().outputPath(`${name}.png`));
      };

      const theme = async (name: "Light" | "Dark") => {
        const route = await window.evaluate(() => location.hash);
        await openFooterLink(window, "Settings");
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
        const dialog = window.getByRole("dialog", {
          name: "Choose model",
          exact: true,
        });

        await expect(dialog.getByRole("combobox", { name: "Search models" })).toBeFocused();

        await dialog.getByRole("option", { name: "Fixture Opus", exact: true }).click();

        await expect(dialog).toHaveCount(0);
        await expect(picker).toBeFocused();
        await expect(picker).toHaveAccessibleName("Model: OpenCode, Fixture Opus");
      };

      await desktop.resize(1280, 860);
      await theme("Light");
      await window.getByRole("link", { name: "New mission", exact: true }).click();
      const form = window.getByRole("form", {
        name: "New mission",
        exact: true,
      });

      const picker = form.getByRole("button", { name: /^Model: / });

      await expect(picker).toHaveAccessibleName("Model: OpenCode, Default (Fixture Opus)");
      await expect(picker).toHaveAccessibleDescription("Default");

      await shot("composer-new-mission-light");

      await picker.click();
      const dialog = window.getByRole("dialog", {
        name: "Choose model",
        exact: true,
      });

      await expect(dialog.getByRole("option", { name: "Fixture Opus", exact: true })).toBeVisible();

      await shot("composer-model-picker-light");
      await window.keyboard.press("Escape");

      await expect(dialog).toHaveCount(0);

      await chooseOpus(form);

      await expect(picker).toHaveAccessibleDescription("Default");

      await chooseEffort(window, form, "High");
      await picker.click();

      await expect(window.getByRole("button", { name: "Effort High", exact: true })).toBeVisible();

      await shot("composer-traits-menu-light");
      await window.keyboard.press("Escape");

      await expect(picker).toHaveAccessibleDescription("High");
      await expect(picker).toContainText("Fixture Opus · High");

      await form.getByLabel("Prompt", { exact: true }).fill("Plan the composer work");
      await form.getByRole("button", { name: "Start mission", exact: true }).click();

      await expect(window).toHaveURL(/#\/missions\//);

      const started = await request(window, { type: "snapshot" });

      if (started.type !== "snapshot") throw new Error("Expected authoritative snapshot");
      const missionId = started.snapshot.missions[0]!.id;

      expect(started.snapshot.missions[0]).toMatchObject({
        agentAccountId: account.id,
      });

      await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(1);

      const chat = window.getByRole("form", {
        name: "Send message",
        exact: true,
      });

      const followUp = chat.getByRole("button", { name: /^Model: / });

      await expect(followUp).toHaveAccessibleName("Model: OpenCode, Fixture Opus");
      await expect(followUp).toHaveAccessibleDescription("High");

      await followUp.click();

      await dialog.getByRole("combobox", { name: "Search models" }).fill("haiku");
      await window.keyboard.press("Enter");

      await expect(followUp).toHaveAccessibleName("Model: OpenCode, Fixture Haiku");
      await expect(followUp).toHaveAccessibleDescription("");

      await chat.getByLabel("Message", { exact: true }).fill("Keep going");
      await chat.getByLabel("Message", { exact: true }).press("Enter");
      const stop = chat.getByRole("button", {
        name: "Stop agent",
        exact: true,
      });

      await expect(stop).toBeEnabled();
      await expect(chat.getByRole("button", { name: "Send message", exact: true })).toHaveCount(0);

      await expect
        .poll(() => sent(fixture.server, "Plan the composer work", "Keep going"))
        .toEqual([
          { model: "fixture-opus", effort: "high" },
          { model: "fixture-haiku", effort: null },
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

      await expect(picker).toHaveAccessibleName("Model: OpenCode, Default (Fixture Opus)");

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
      await picker.click();

      await expect(
        window.getByRole("button", { name: "Effort Default", exact: true }),
      ).toBeVisible();

      await shot("composer-traits-menu-dark");
      await window.keyboard.press("Escape");
      await window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, missionId);

      expect(hanging.requests.map((item) => item.aborted)).toEqual([false]);

      await stop.click();

      await expect(window.getByRole("status").filter({ hasText: /^Agent stopped$/ })).toBeVisible();
      await expect(chat.getByRole("button", { name: "Send message", exact: true })).toBeVisible();
      await expect.poll(() => hanging.requests.map((item) => item.aborted)).toEqual([true]);
    },
    { models },
  );
});

test("Attachments and file references reach the Run, round-trip in the transcript and stay owned by their Mission", async () => {
  test.setTimeout(90_000);
  await withModelDesktop(async (desktop, fixture) => {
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

    const skill = path.join(desktop.dataDirectory, "skills", ".agents", "skills", "stocktake");
    await mkdir(skill, { recursive: true });
    await writeFile(
      path.join(skill, "SKILL.md"),
      "---\nname: stocktake\ndescription: Count the pantry\n---\nCount every shelf twice.\n",
    );

    const { window, account } = await fixture.launch();
    const created = await request(window, {
      type: "create-project",
      name: "Pantry",
      sources: [{ type: "local", path: repository }],
    });

    if (created.type !== "project-created") throw new Error("Expected a Project");
    const project = created.snapshot.projects.find((item) => item.id === created.projectId);
    const pantry = project?.repositories[0];

    if (!pantry) throw new Error("Expected a repository");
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
        target: {
          type: "file" as const,
          repositoryId: pantry.id,
          path: "src/stock.ts",
        },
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
      context: {
        mentions,
        attachmentIds: [image.attachment.id, text.attachment.id],
      },
      model: null,
      effort: null,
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
    const response = fixture.server
      .conversationRequests()
      .find((item) => lastUserText(item).includes(prompt));

    if (!response) throw new Error("Expected the Run's model request");
    const sentPrompt = lastUserText(response);

    expect(images(response)).toEqual([`data:image/png;base64,${pixel}`]);
    expect(sentPrompt).toContain(`\n\nUser prompt:\n${prompt}`);
    expect(sentPrompt).toContain(
      `Mentions in the user prompt, by their exact text:\n- "@stock.ts" means the file ${path.join(workspace.workspacePath, "src", "stock.ts")} (Repository ${pantry.name})\n- "/stocktake" means the skill "stocktake": before answering, read its file ${path.join(skill, "SKILL.md")} and follow it, resolving relative paths against ${skill}.`,
    );

    const attachedPath = sentPrompt
      .split("\n")
      .find((line) => line.endsWith("(notes.txt, text/plain, 12 bytes)"))
      ?.match(/^- (\/\S+\/notes\.txt) /)?.[1];

    if (!attachedPath) throw new Error("Expected the text attachment's absolute path");

    expect(await readFile(attachedPath, "utf8")).toBe("Restock rye\n");
    expect(sentPrompt).toContain("Attached images, included with this message: shelf.png");

    expect(
      await request(window, {
        type: "attachment-content",
        missionId,
        attachmentId: image.attachment.id,
      }),
    ).toMatchObject({
      type: "attachment-content",
      attachment: image.attachment,
      data: pixel,
    });

    const other = await request(window, {
      type: "start-mission",
      projectId: created.projectId,
      agentAccountId: account.id,
      mode: "checkout",
      prompt: "Discuss the product",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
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
        approvalMode: "ask",
      }),
    ).toMatchObject({ type: "error", field: "attachment" });
  });
});

test("A custom agent added in Settings offers its models until it is removed", async () => {
  await withModelDesktop(
    async (desktop, fixture) => {
      const { window } = await fixture.launch();
      const file = path.join(desktop.dataDirectory, "agents", "custom.json");

      await openModelSettings(window, "models");

      const section = window.getByRole("region", { name: "Custom agents", exact: true });

      await section.getByRole("button", { name: "Add agent", exact: true }).click();

      const adding = window.getByRole("dialog", { name: "Add a custom agent", exact: true });

      await expect(adding.getByLabel("Name")).toBeFocused();

      await adding.getByLabel("Name").fill("Sous-chef");
      await adding.getByLabel("Command").fill("/nowhere/sous-chef");
      await window.keyboard.press("Enter");

      await expect(adding).toBeHidden();
      await expect(section.getByText("Chef can't find this command")).toBeVisible();

      await section.getByRole("button", { name: "Edit Sous-chef", exact: true }).click();

      const editing = window.getByRole("dialog", { name: "Edit custom agent", exact: true });

      await editing.getByLabel("Command").fill(fixtureAgentPath(desktop.dataDirectory));
      await editing.getByLabel("Arguments").fill("acp\n--quiet");
      await editing.getByRole("button", { name: "Save", exact: true }).click();

      await expect(editing).toBeHidden();
      await expect(section.getByText("Chef can't find this command")).toBeHidden();

      expect(JSON.parse(await readFile(file, "utf8"))).toEqual([
        {
          id: "sous-chef",
          name: "Sous-chef",
          command: fixtureAgentPath(desktop.dataDirectory),
          args: ["acp", "--quiet"],
        },
      ]);

      await openModelSettings(window, "available");

      const offered = window.getByText("sous-chef/fixture-opus", { exact: true });

      await expect(offered).toBeVisible({ timeout: 20_000 });

      await openModelSettings(window, "models");
      await section.getByRole("button", { name: "Remove Sous-chef", exact: true }).click();
      await window.getByRole("button", { name: "Remove agent", exact: true }).click();

      await expect(section.getByText("No custom agents yet.")).toBeVisible();
      expect(JSON.parse(await readFile(file, "utf8"))).toEqual([]);

      await openModelSettings(window, "available");

      await expect(offered).toBeHidden();
    },
    { models },
  );
});
