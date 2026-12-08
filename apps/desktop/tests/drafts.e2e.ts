import { execFileSync } from "node:child_process";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import { choosePi, fixtureGenerations, piFixtureModel, withPiDesktop } from "./pi-fixture";
import { images, lastToolResult, messageText, stepOf, submit, tagged } from "./pi-model-server";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshotOf(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected snapshot");
  return reply.snapshot;
}

test("opening a draft leaves its edit time and list position alone until its content changes", async () => {
  test.setTimeout(90_000);
  await withDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "projects", "kitchen");

    await mkdir(repository, { recursive: true });
    execFileSync("git", ["-C", repository, "init", "--initial-branch=main"]);
    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const created = await request(window, {
      type: "create-project",
      name: "Kitchen",
      sources: [{ type: "local", path: repository }],
    });

    if (created.type !== "project-created") throw new Error("Expected a Project");
    const createDraft = async (title: string, body: string) => {
      const reply = await request(window, {
        type: "create-draft",
        projectId: created.projectId,
        title,
        body,
      });

      if (reply.type !== "draft-created") throw new Error("Expected a draft");
      return reply.draftId;
    };

    const pantryId = await createDraft(
      "Pantry",
      "# Pantry\n\n- [ ] Restock salt\n- [x] Buy pepper\n\n1. Sort shelves\n2. Label jars",
    );

    await new Promise((resolve) => setTimeout(resolve, 20));

    const platingId = await createDraft("Plating", "## Plating\n\nPlate the dish nicely.");
    const updatedAtOf = async (draftId: string) =>
      (await snapshotOf(window)).drafts.find((item) => item.id === draftId)?.updatedAt ?? "";

    const pantryEdited = await updatedAtOf(pantryId);
    const platingEdited = await updatedAtOf(platingId);

    expect(pantryEdited < platingEdited).toBe(true);

    await window.getByRole("link", { name: "Drafts", exact: true }).click();
    const list = () => window.getByRole("region", { name: /^Kitchen/ });
    const rows = () => list().locator("[data-draft-row]");
    const row = (name: string) => list().getByRole("button", { name: new RegExp(`^${name}`) });
    const editor = () => window.getByRole("region", { name: "Draft editor", exact: true });
    const body = () => editor().getByRole("textbox", { name: "Draft", exact: true });
    const title = () => editor().getByRole("textbox", { name: "Title", exact: true });
    const status = () => editor().getByRole("status");

    await expect(rows()).toHaveCount(2);
    await expect(rows().nth(0)).toHaveAttribute("data-draft-row", platingId);
    await expect(rows().nth(1)).toHaveAttribute("data-draft-row", pantryId);

    await window.evaluate(() => {
      const seen = new Set<string>();

      new MutationObserver(() => {
        document
          .querySelectorAll('[aria-label="Draft editor"] [role="status"]')
          .forEach((node) => seen.add(node.textContent ?? ""));

        document.body.dataset.draftStatuses = [...seen].join("|");
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });

    await row("Pantry").click();

    await expect(title()).toHaveValue("Pantry");
    await expect(body().getByRole("checkbox", { name: "Restock salt" })).toBeVisible();

    await body().getByText("Sort shelves").click();
    await title().focus();
    await body().focus();
    await window.waitForTimeout(1_500);

    await row("Plating").click();

    await expect(title()).toHaveValue("Plating");

    await row("Pantry").click();

    await expect(title()).toHaveValue("Pantry");

    await window.waitForTimeout(1_500);

    await expect(status()).toHaveText("Saved");
    await expect(window.locator("body")).not.toHaveAttribute("data-draft-statuses", /Saving/);
    expect(await updatedAtOf(pantryId)).toBe(pantryEdited);
    expect(await updatedAtOf(platingId)).toBe(platingEdited);
    await expect(rows().nth(0)).toHaveAttribute("data-draft-row", platingId);
    await expect(rows().nth(1)).toHaveAttribute("data-draft-row", pantryId);
    await expect(rows().nth(1).locator("time")).toHaveAttribute("datetime", pantryEdited);

    await body().getByText("Label jars").click();
    await window.keyboard.type(" by spice");

    await expect.poll(async () => (await updatedAtOf(pantryId)) > platingEdited).toBe(true);
    await expect(rows().nth(0)).toHaveAttribute("data-draft-row", pantryId);
    await expect(status()).toHaveText("Saved");
    expect((await snapshotOf(window)).drafts.find((item) => item.id === pantryId)?.body).toContain(
      " by spice",
    );
  });
});

test("drafts are markdown documents that stay separate, improve with AI on a selection or the whole draft, survive a restart, and launch a mission", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "projects", "kitchen");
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
    await writeFile(path.join(repository, "src", "recipe.ts"), "export const salt = 1;\n");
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

    pi.server.generate("draft", (sent) =>
      tagged(sent, "selection") === "" && stepOf(sent) === 0
        ? {
            chunks: [{ hold: "draft" }],
            toolCall: { name: "read", arguments: { path: "src/recipe.ts" } },
          }
        : fixtureGenerations.draft(sent),
    );

    let { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const created = await request(window, {
      type: "create-project",
      name: "Kitchen",
      sources: [{ type: "local", path: repository }],
    });

    if (created.type !== "project-created") throw new Error("Expected a Project");
    const project = created.snapshot.projects.find((item) => item.id === created.projectId);
    const kitchen = project?.repositories[0];

    if (!kitchen) throw new Error("Expected a repository");

    await window.getByRole("link", { name: "Drafts", exact: true }).click();

    await expect(window.getByRole("heading", { name: "Drafts", level: 1 })).toBeVisible();
    await expect(window.getByText("No drafts yet.")).toBeVisible();
    await expect(window.getByText("Write down your first feature idea")).toBeVisible();

    await window.getByRole("button", { name: "New draft", exact: true }).first().click();
    const editor = () => window.getByRole("region", { name: "Draft editor", exact: true });
    const title = () => editor().getByRole("textbox", { name: "Title", exact: true });
    const body = () => editor().getByRole("textbox", { name: "Draft", exact: true });
    const saved = () => editor().getByText("Saved", { exact: true });
    const launch = () => editor().getByRole("button", { name: "Launch", exact: true });

    await expect(title()).toBeFocused();

    await title().fill("Salt reduction");
    await title().press("Enter");

    await expect(body()).toBeFocused();

    await window.keyboard.type("# Goal");
    await window.keyboard.press("Enter");
    await window.keyboard.type("Use less salt everywhere");

    await expect(body().getByRole("heading", { level: 1, name: "Goal" })).toBeVisible();
    await expect(saved()).toBeVisible();

    const second = await request(window, {
      type: "create-draft",
      projectId: created.projectId,
      title: "Plating",
      body: "## Plating\n\nPlate the dish nicely.",
    });

    if (second.type !== "draft-created") throw new Error("Expected a draft");
    const list = () => window.getByRole("region", { name: /^Kitchen/ });
    const row = (name: string) => list().getByRole("button", { name: new RegExp(`^${name}`) });

    await expect(row("Salt reduction")).toBeVisible();
    await expect(row("Plating")).toBeVisible();

    await row("Plating").click();

    await expect(title()).toHaveValue("Plating");
    await expect(body().getByRole("heading", { level: 2, name: "Plating" })).toBeVisible();

    await row("Salt reduction").click();

    await expect(title()).toHaveValue("Salt reduction");
    await expect(body().getByRole("heading", { level: 1, name: "Goal" })).toBeVisible();
    await expect(body()).not.toContainText("Plate the dish");

    const ask = () => editor().getByRole("region", { name: "Ask AI", exact: true });
    const instruction = () => ask().getByRole("combobox", { name: "Instruction", exact: true });
    const glow = () => editor().locator('[data-slot="markdown-document"]');
    const titleGlow = () => editor().locator('[data-slot="assist-field"]');

    await editor().getByRole("button", { name: "Ask AI", exact: true }).click();

    await expect(ask()).toContainText("the whole draft");
    await expect(instruction()).toBeFocused();

    await instruction().fill("Cover edge cases");
    await instruction().press("Enter");

    await expect(glow()).toHaveAttribute("data-assist", "working");
    await expect(titleGlow()).toHaveAttribute("data-assist", "working");
    await expect(title()).toHaveAttribute("readonly", "");
    await expect(body()).toHaveAttribute("aria-busy", "true");
    await expect(launch()).toBeDisabled();

    await pi.server.waiting("draft");
    pi.server.release("draft");

    await expect(ask().getByRole("status")).toHaveText(
      "Applied “Cover edge cases” to the whole draft",
    );

    await expect(body().getByRole("checkbox", { name: "Cover edge cases" })).toBeVisible();

    await ask().getByRole("button", { name: /^Done/ }).click();

    await expect(ask()).toHaveCount(0);
    await expect(launch()).toBeEnabled();
    await expect(body()).toHaveAttribute("contenteditable", "true");
    await expect(glow()).not.toHaveAttribute("data-assist", /./);
    await expect(titleGlow()).not.toHaveAttribute("data-assist", /./);

    const withCriteria =
      "# Goal\n\nUse less salt everywhere\n\n## Acceptance criteria\n\n- [ ] Cover edge cases";

    const savedBody = async () =>
      (await snapshotOf(window)).drafts.find((item) => item.title === "Salt reduction")?.body;

    await expect.poll(savedBody).toBe(withCriteria);

    const assisted = pi.server.requests.filter((sent) => sent.kind === "draft");

    expect(assisted).toHaveLength(2);
    expect(lastToolResult(assisted[1]!)).toContain("export const salt = 1;");
    expect(messageText(assisted[0]!.messages[0])).toContain(await realpath(repository));
    expect(assisted[0]!.tools.toSorted()).toEqual(["find", "grep", "ls", "read", "submit_result"]);

    await body().getByText("Use less salt everywhere").click({ clickCount: 3 });
    await window.keyboard.press("ControlOrMeta+j");

    await expect(ask()).toContainText("the selection");

    await instruction().fill("Improve writing");
    await instruction().press("Enter");

    await expect(body()).toContainText("USE LESS SALT EVERYWHERE (Improve writing)");
    await expect(body()).not.toContainText("Use less salt everywhere");
    await expect(body().getByRole("heading", { level: 1, name: "Goal" })).toBeVisible();

    await ask().getByRole("button", { name: "Undo", exact: true }).click();

    await expect(ask()).toHaveCount(0);
    await expect(body()).toContainText("Use less salt everywhere");
    await expect(body()).not.toContainText("USE LESS SALT");
    await expect.poll(savedBody).toBe(withCriteria);
    await expect(saved()).toBeVisible();

    const heading = () => editor().getByRole("heading", { level: 2, name: "Salt reduction" });
    const crumb = () => editor().getByRole("navigation", { name: "Breadcrumb", exact: true });
    const savedTitles = async () => (await snapshotOf(window)).drafts.map((item) => item.title);

    await editor().getByRole("button", { name: "Ask AI", exact: true }).click();
    await instruction().fill("Rename to Low-sodium kitchen");
    await instruction().press("Enter");

    await expect(ask().getByRole("status")).toHaveText(
      "Applied “Rename to Low-sodium kitchen” to the whole draft and title",
    );

    await expect(title()).toHaveValue("Low-sodium kitchen");
    await expect(crumb()).toContainText("Low-sodium kitchen");
    await expect(
      editor().getByRole("heading", { level: 2, name: "Low-sodium kitchen" }),
    ).toBeAttached();

    await expect.poll(savedTitles).toContain("Low-sodium kitchen");
    await expect(body().getByRole("checkbox", { name: "Cover edge cases" })).toBeVisible();

    await ask().getByRole("button", { name: "Undo", exact: true }).click();

    await expect(ask()).toHaveCount(0);
    await expect(title()).toHaveValue("Salt reduction");
    await expect(crumb()).toContainText("Salt reduction");
    await expect(heading()).toBeAttached();
    await expect.poll(savedTitles).toContain("Salt reduction");
    await expect.poll(savedBody).toBe(withCriteria);

    for (const [rename, error] of [
      ["blank", null],
      ["long", "The AI's title is longer than 120 characters. Ask for something shorter."],
    ] as const) {
      await editor().getByRole("button", { name: "Ask AI", exact: true }).click();
      await instruction().fill(`Rename to ${rename}`);
      await instruction().press("Enter");

      if (error) await expect(ask().getByRole("alert")).toHaveText(error);
      else
        await expect(ask().getByRole("status")).toHaveText(
          "Applied “Rename to blank” to the whole draft",
        );

      await ask()
        .getByRole("button", { name: error ? "Close" : /^Done/ })
        .click();

      await expect(ask()).toHaveCount(0);
      await expect(title()).toHaveValue("Salt reduction");
    }

    await expect(saved()).toBeVisible();
    await expect.poll(savedTitles).toContain("Salt reduction");
    await expect.poll(savedBody).toBe(withCriteria);

    await desktop.close();
    await desktop.stopDaemon();
    ({ window } = await pi.launch());
    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.getByRole("link", { name: "Drafts", exact: true }).click();

    await expect(window.getByText("Pick a draft to keep writing")).toBeVisible();
    await expect(row("Salt reduction")).toBeVisible();
    await expect(row("Plating")).toBeVisible();

    await row("Salt reduction").click();

    await expect(body().getByRole("checkbox", { name: "Cover edge cases" })).toBeVisible();

    await row("Plating").click();
    await editor().getByRole("button", { name: "Launch", exact: true }).click();

    const form = window.getByRole("form", { name: "New mission", exact: true });

    await expect(form.getByLabel("Prompt", { exact: true })).toHaveText(
      /^## Plating\s*Plate the dish nicely\.$/,
    );

    const harness = form.getByRole("button", { name: /^Model: / });

    await expect(harness).toHaveAccessibleName(/^Model: Fixture Lab/);

    await choosePi(window, form);
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);

    const message = window.getByRole("article", { name: "You message", exact: true });

    await expect(message).toContainText("Plate the dish nicely.");

    const missionId = window.url().split("/missions/")[1]!;
    const launched = (await snapshotOf(window)).drafts.find((item) => item.id === second.draftId);

    expect(launched?.launchedMissionId).toBe(missionId);

    await window.getByRole("link", { name: "Drafts", exact: true }).click();
    const launchedToggle = list().getByRole("button", { name: "Launched 1", exact: true });

    await expect(row("Plating")).toHaveCount(0);
    await expect(launchedToggle).toHaveAttribute("aria-expanded", "false");

    await launchedToggle.click();
    await row("Plating").click();
    await editor()
      .getByRole("link", { name: /^Open “/ })
      .click();

    await expect(window).toHaveURL(new RegExp(`#/missions/${missionId}$`));

    await window.getByRole("link", { name: "Drafts", exact: true }).click();
    await row("Salt reduction").click();
    await editor()
      .getByRole("button", { name: "Delete draft Salt reduction", exact: true })
      .click();

    await window
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete", exact: true })
      .click();

    await expect(row("Salt reduction")).toHaveCount(0);
    await expect.poll(async () => (await snapshotOf(window)).drafts.length).toBe(1);

    await expect
      .poll(async () =>
        (await snapshotOf(window)).activity.some((entry) => entry.missionId === missionId),
      )
      .toBe(false);

    await request(window, { type: "set-mission-archived", missionId, archived: true });
    await request(window, { type: "prune-archived-missions", olderThanHours: 0 });
    const pruned = (await snapshotOf(window)).drafts.find((item) => item.id === second.draftId);

    expect(pruned?.launchedMissionId).toBeNull();
    expect(pruned?.launchedAt).not.toBeNull();

    await request(window, { type: "delete-project", projectId: created.projectId });

    expect((await snapshotOf(window)).drafts).toEqual([]);
  });
});

test("Ask AI keeps running when you leave its draft and lands the result in the stored draft", async () => {
  test.setTimeout(150_000);
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "projects", "kitchen");

    await mkdir(repository, { recursive: true });
    execFileSync("git", ["-C", repository, "init", "--initial-branch=main"], {
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    });

    const overflow =
      "The AI's version is longer than 16,384 characters. Ask for something shorter.";

    pi.server.generate("draft", (sent) => {
      const instruction = tagged(sent, "instruction");

      if (stepOf(sent) !== 0 || !instruction.startsWith("Gate "))
        return fixtureGenerations.draft(sent);

      return {
        ...(instruction === "Gate overflow"
          ? submit({ markdown: "x".repeat(16_385), title: null })
          : fixtureGenerations.draft(sent)),
        chunks: [{ hold: `draft.${instruction}` }],
      };
    });

    let { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const created = await request(window, {
      type: "create-project",
      name: "Kitchen",
      sources: [{ type: "local", path: repository }],
    });

    if (created.type !== "project-created") throw new Error("Expected a Project");
    const createDraft = async (title: string, body: string) => {
      const reply = await request(window, {
        type: "create-draft",
        projectId: created.projectId,
        title,
        body,
      });

      if (reply.type !== "draft-created") throw new Error("Expected a draft");
      return reply.draftId;
    };

    const spicesId = await createDraft("Spices", "Sort the spices.");
    const platingId = await createDraft("Plating", "Plate the dish nicely.");
    const stored = async (draftId: string) => {
      const snapshot = await snapshotOf(window);

      return {
        body: snapshot.drafts.find((item) => item.id === draftId)?.body,
        assist: snapshot.draftAssists.find((item) => item.draftId === draftId)?.status ?? null,
      };
    };

    const list = () => window.getByRole("region", { name: /^Kitchen/ });
    const row = (name: string) => list().getByRole("button", { name: new RegExp(`^${name}`) });
    const editor = () => window.getByRole("region", { name: "Draft editor", exact: true });
    const title = () => editor().getByRole("textbox", { name: "Title", exact: true });
    const body = () => editor().getByRole("textbox", { name: "Draft", exact: true });
    const glow = () => editor().locator('[data-slot="markdown-document"]');
    const launch = () => editor().getByRole("button", { name: "Launch", exact: true });
    const ask = () => editor().getByRole("region", { name: "Ask AI", exact: true });
    const instruction = () => ask().getByRole("combobox", { name: "Instruction", exact: true });
    const askAi = async (text: string) => {
      await editor().getByRole("button", { name: "Ask AI", exact: true }).click();
      await instruction().fill(text);
      await instruction().press("Enter");

      await expect(glow()).toHaveAttribute("data-assist", "working");
    };

    const expectWorking = async (text: string) => {
      await expect(glow()).toHaveAttribute("data-assist", "working");
      await expect(body()).toHaveAttribute("aria-busy", "true");
      await expect(body()).toHaveAttribute("contenteditable", "false");
      await expect(launch()).toBeDisabled();
      await expect(instruction()).toHaveText(text);
      await expect(ask().getByRole("button", { name: "Stop", exact: true })).toBeVisible();
    };

    await window.getByRole("link", { name: "Drafts", exact: true }).click();
    await row("Spices").click();
    await askAi("Gate switch");
    await pi.server.waiting("draft.Gate switch");

    await row("Plating").click();

    await expect(title()).toHaveValue("Plating");
    await expect(ask()).toHaveCount(0);
    await expect(row("Spices")).toContainText("AI working");
    await expect(row("Plating")).not.toContainText("AI working");

    await askAi("Gate parallel");
    await pi.server.waiting("draft.Gate parallel");

    await expect(row("Plating")).toContainText("AI working");

    await window.keyboard.press("Escape");

    await expect(glow()).not.toHaveAttribute("data-assist", /./);
    await expect(ask().getByRole("button", { name: "Ask AI", exact: true })).toBeVisible();
    await expect
      .poll(() => stored(platingId))
      .toEqual({ body: "Plate the dish nicely.", assist: null });

    await expect(row("Plating")).not.toContainText("AI working");
    await expect(row("Spices")).toContainText("AI working");

    await ask().getByRole("button", { name: "Close", exact: true }).click();
    pi.server.release("draft.Gate switch");

    const switched = "Sort the spices.\n\n## Acceptance criteria\n\n- [ ] Gate switch";

    await expect.poll(() => stored(spicesId)).toEqual({ body: switched, assist: "applied" });
    await expect(row("Spices")).not.toContainText("AI working");
    await expect(title()).toHaveValue("Plating");
    await expect(body()).toHaveText("Plate the dish nicely.");

    await row("Spices").click();

    await expect(ask().getByRole("status")).toHaveText("Applied “Gate switch” to the whole draft");
    await expect(body().getByRole("checkbox", { name: "Gate switch" })).toBeVisible();

    await ask().getByRole("button", { name: "Undo", exact: true }).click();

    await expect(ask()).toHaveCount(0);
    await expect(body()).toHaveText("Sort the spices.");
    await expect.poll(() => stored(spicesId)).toEqual({ body: "Sort the spices.", assist: null });

    await askAi("Gate away");
    await pi.server.waiting("draft.Gate away");
    await window.getByRole("link", { name: "New mission", exact: true }).click();

    await expect(window.getByRole("form", { name: "New mission", exact: true })).toBeVisible();
    await expect(editor()).toHaveCount(0);
    expect((await stored(spicesId)).assist).toBe("working");

    await window.getByRole("link", { name: "Drafts", exact: true }).click();
    await row("Spices").click();
    await expectWorking("Gate away");

    pi.server.release("draft.Gate away");

    await expect(ask().getByRole("status")).toHaveText("Applied “Gate away” to the whole draft");
    await expect(body().getByRole("checkbox", { name: "Gate away" })).toBeVisible();
    await expect(ask().getByRole("button", { name: "Done", exact: false })).toBeFocused();
    await expect
      .poll(() => stored(spicesId))
      .toEqual({
        body: "Sort the spices.\n\n## Acceptance criteria\n\n- [ ] Gate away",
        assist: "applied",
      });

    await ask().getByRole("button", { name: /^Done/ }).click();

    await expect(ask()).toHaveCount(0);
    await expect.poll(async () => (await stored(spicesId)).assist).toBeNull();
    await expect(editor().getByText("Saved", { exact: true })).toBeVisible();

    const away = (await stored(spicesId)).body;

    await askAi("Gate overflow");
    await pi.server.waiting("draft.Gate overflow");
    await row("Plating").click();
    pi.server.release("draft.Gate overflow");

    await expect.poll(async () => (await stored(spicesId)).assist).toBe("failed");

    await row("Spices").click();

    await expect(ask().getByRole("alert")).toHaveText(overflow);
    await expect(instruction()).toHaveText("Gate overflow");
    await expect(launch()).toBeEnabled();
    expect((await stored(spicesId)).body).toBe(away);

    await ask().getByRole("button", { name: "Close", exact: true }).click();

    await expect(ask()).toHaveCount(0);
    await expect.poll(async () => (await stored(spicesId)).assist).toBeNull();

    await body().getByText("Sort the spices.").click({ clickCount: 3 });
    await window.keyboard.press("ControlOrMeta+j");

    await expect(ask()).toContainText("the selection");

    await instruction().fill("Gate selection");
    await instruction().press("Enter");
    await pi.server.waiting("draft.Gate selection");

    const elsewhere = "Sort the herbs.\n\n## Acceptance criteria\n\n- [ ] Gate away";

    await request(window, {
      type: "update-draft",
      draftId: spicesId,
      title: "Spices",
      body: elsewhere,
    });

    await expect(body()).toContainText("Sort the herbs.");

    pi.server.release("draft.Gate selection");

    await expect(ask().getByRole("alert")).toHaveText(
      "The selected text changed while the AI was working, so nothing was applied. Select it again and retry.",
    );

    await expect(body()).toContainText("Sort the herbs.");
    await expect(body()).not.toContainText("SORT THE SPICES");
    expect((await stored(spicesId)).body).toBe(elsewhere);

    await ask().getByRole("button", { name: "Close", exact: true }).click();

    await row("Plating").click();
    await askAi("Gate delete");
    await pi.server.waiting("draft.Gate delete");

    const deleting = pi.server.requests.findLast((sent) => sent.kind === "draft");

    await editor().getByRole("button", { name: "Delete draft Plating", exact: true }).click();
    await window
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete", exact: true })
      .click();

    await expect(row("Plating")).toHaveCount(0);
    await expect.poll(() => deleting?.aborted).toBe(true);
    expect((await snapshotOf(window)).draftAssists).toEqual([]);

    await row("Spices").click();
    await askAi("Gate restart");
    await pi.server.waiting("draft.Gate restart");

    await desktop.close();
    await desktop.stopDaemon();
    ({ window } = await pi.launch());
    await window.emulateMedia({ reducedMotion: "reduce" });

    expect((await snapshotOf(window)).draftAssists).toEqual([]);

    await window.getByRole("link", { name: "Drafts", exact: true }).click();
    await row("Spices").click();

    await expect(body()).toContainText("Sort the herbs.");
    await expect(ask()).toHaveCount(0);
    await expect(glow()).not.toHaveAttribute("data-assist", /./);
    await expect(launch()).toBeEnabled();
    await expect(row("Spices")).not.toContainText("AI working");
  });
});

test("Ask AI runs with the model, effort and attachments chosen in its composer", async () => {
  test.setTimeout(90_000);
  await withPiDesktop(
    async (desktop, pi) => {
      const repository = path.join(desktop.directory, "projects", "pantry");
      await mkdir(repository, { recursive: true });
      execFileSync("git", ["-C", repository, "init", "--initial-branch=main"], {
        env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      });

      const { window } = await pi.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });
      const created = await request(window, {
        type: "create-project",
        name: "Pantry",
        sources: [{ type: "local", path: repository }],
      });

      if (created.type !== "project-created") throw new Error("Expected a Project");
      const draft = await request(window, {
        type: "create-draft",
        projectId: created.projectId,
        title: "Spices",
        body: "Sort the spices.",
      });

      if (draft.type !== "draft-created") throw new Error("Expected a draft");

      await window.getByRole("link", { name: "Drafts", exact: true }).click();
      await window
        .getByRole("region", { name: /^Pantry/ })
        .getByRole("button", { name: /^Spices/ })
        .click();

      const editor = window.getByRole("region", { name: "Draft editor", exact: true });
      const body = editor.getByRole("textbox", { name: "Draft", exact: true });
      const ask = editor.getByRole("region", { name: "Ask AI", exact: true });

      await editor.getByRole("button", { name: "Ask AI", exact: true }).click();

      const selector = ask.getByRole("button", { name: /^Model: / });

      await expect(selector).toHaveAccessibleName("Model: Fixture Lab, Default (Fixture Opus)");

      await selector.click();
      const picker = window.getByRole("dialog", { name: "Choose model", exact: true });

      await expect(picker).toBeVisible();

      await window.keyboard.press("Escape");

      await expect(picker).toHaveCount(0);
      await expect(ask).toBeVisible();

      await choosePi(window, ask, "Fixture Sonnet");

      await expect(selector).toHaveAccessibleDescription("Default");

      await selector.click();

      const reasoning = window
        .getByRole("dialog", { name: "Model details", exact: true })
        .getByRole("slider");

      await expect(
        window
          .getByRole("dialog", { name: "Model details", exact: true })
          .getByRole("switch", { name: "Auto", exact: true }),
      ).toHaveCount(0);

      await reasoning.focus();
      await reasoning.press("End");

      for (let step = 0; step < 8; step += 1) {
        if ((await reasoning.getAttribute("aria-valuetext")) === "High") break;
        await reasoning.press("ArrowLeft");
      }

      await expect(reasoning).toHaveAttribute("aria-valuetext", "High");

      await window.keyboard.press("Escape");

      await expect(picker).toHaveCount(0);
      await expect(selector).toHaveAccessibleDescription("High");

      const instruction = ask.getByRole("combobox", { name: "Instruction", exact: true });
      await instruction.fill("List the jars ");
      await ask.locator('input[type="file"]').setInputFiles({
        name: "shelf.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          "base64",
        ),
      });

      const shelf = instruction
        .locator('[data-slot="composer-mention"]')
        .filter({ hasText: "shelf.png" });

      await expect(shelf).toBeVisible();
      await expect(shelf).not.toContainText("Attaching");

      await instruction.press("Enter");

      await expect(ask.getByRole("status")).toHaveText(
        /^Applied “List the jars .*” to the whole draft$/,
      );

      await expect(body.getByRole("checkbox", { name: "List the jars" })).toBeVisible();

      const assisted = pi.server.requests.filter((sent) => sent.kind === "draft");

      expect(assisted).toHaveLength(1);
      expect(assisted[0]!.model).toBe("fixture-sonnet");
      expect(assisted[0]!.reasoningEffort).toBe("high");
      expect(images(assisted[0]!)).toHaveLength(1);
    },
    {
      models: [piFixtureModel, { id: "fixture-sonnet", name: "Fixture Sonnet", reasoning: true }],
    },
  );
});
