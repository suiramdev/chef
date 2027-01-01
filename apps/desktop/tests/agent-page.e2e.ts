import { execFileSync } from "node:child_process";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { createTeam, withModelDesktop } from "./model-fixture";
import { lastUserText, messageText, type ModelRequest } from "./model-server";
import { openAgentWork } from "./thinking";

const systemOf = (request: ModelRequest) =>
  request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

const olderRuns = 21;

const seedOlderRunsScript = `
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

const [filename, threadId, missionId, runs] = process.argv.slice(1);
const db = new DatabaseSync(filename);
const [run] = db.prepare("SELECT * FROM thread_runs WHERE thread_id = ? AND parent_run_id IS NULL").all(threadId);
const events = db.prepare("SELECT * FROM thread_events WHERE run_id = ? ORDER BY sequence").all(run.id);
let sequence = db.prepare("SELECT MAX(sequence) AS last FROM thread_events WHERE thread_id = ?").get(threadId).last;
let last;

db.exec("BEGIN");

for (let index = 1; index <= Number(runs); index++) {
  const runId = randomUUID();
  const messages = new Map();
  const columns = Object.keys(run);

  db.prepare("INSERT INTO thread_runs (" + columns.join(",") + ") VALUES (" + columns.map(() => "?").join(",") + ")")
    .run(...columns.map((column) => (column === "id" ? runId : run[column])));

  for (const row of events) {
    const event = JSON.parse(row.event.replaceAll("warm up", "older message " + index));

    sequence += 1;
    event.runId = runId;
    event.sequence = sequence;

    if (event.messageId) {
      if (!messages.has(event.messageId)) messages.set(event.messageId, randomUUID());
      event.messageId = messages.get(event.messageId);
    }

    db.prepare("INSERT INTO thread_events (mission_id, thread_id, run_id, sequence, event) VALUES (?, ?, ?, ?, ?)")
      .run(null, threadId, runId, sequence, JSON.stringify(event));
    last = event;
  }
}

sequence += 1;
db.prepare("INSERT INTO thread_events (mission_id, thread_id, run_id, sequence, event) VALUES (?, ?, ?, ?, ?)").run(
  null,
  threadId,
  last.runId,
  sequence,
  JSON.stringify({ type: "mission-started", startedMissionId: missionId, missionId: null, runId: last.runId, sequence, createdAt: last.createdAt }),
);

db.exec("COMMIT");
db.close();
`;

test("an agent's page is its chat: it answers as the agent, shows working and unread replies in the sidebar, survives a reload, pages older messages and opens the missions it started", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      (modelRequest) =>
        modelRequest.kind === "conversation" &&
        systemOf(modelRequest).includes("You are Dev, ") &&
        lastUserText(modelRequest).includes("fixture:agent-warm-up"),
      () => ({ chunks: ["Kitchen ", { hold: "warm-up" }, "is warm."] }),
    );

    fixture.server.script(
      (modelRequest) =>
        modelRequest.kind === "conversation" &&
        systemOf(modelRequest).includes("You are Dev, ") &&
        lastUserText(modelRequest).includes("fixture:agent-page"),
      () => ({ text: "Dish plated." }),
    );

    fixture.server.script(
      (modelRequest) =>
        modelRequest.kind === "conversation" &&
        lastUserText(modelRequest).includes("fixture:agent-mission"),
      () => ({ chunks: ["Stock ", { hold: "agent-mission" }, "simmered."] }),
    );

    let { window } = await fixture.launch();

    await createTeam(window);

    await window.emulateMedia({ reducedMotion: "reduce" });

    const project = await request(window, {
      type: "create-project",
      name: "Kitchen",
      sources: [],
    });

    if (project.type !== "project-created") throw new Error("Expected a real Project");
    const account = project.snapshot.agentAccounts.find((item) => item.harnessId === "chef");

    if (!account) throw new Error("Expected the seeded Chef account");
    const started = await request(window, {
      type: "start-mission",
      projectId: project.projectId,
      agentAccountId: account.id,
      mode: "checkout",
      prompt: "Stock the pantry",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "auto",
    });

    if (started.type !== "mission-started") throw new Error("Expected a mission");

    await expect
      .poll(
        async () => {
          const replay = await request(window, {
            type: "thread",
            missionId: started.missionId,
            after: 0,
          });

          return (
            replay.type === "thread-state" &&
            replay.events.some(
              (event) => event.type === "run-status" && event.status === "completed",
            )
          );
        },
        { timeout: 30_000 },
      )
      .toBe(true);

    const sidebar = window.getByRole("navigation", { name: "Main", exact: true });
    const devRow = sidebar.getByRole("link", { name: "Dev, Software developer", exact: true });

    const agents = sidebar.getByRole("button", { name: "Agents", exact: true });

    await agents.click();

    await expect(agents).toHaveAttribute("aria-expanded", "true");
    await expect(devRow.getByText("Software developer", { exact: true })).toBeVisible();

    await devRow.click();

    await expect(window.getByRole("heading", { level: 1, name: "Dev", exact: true })).toBeVisible();
    await expect(devRow).toHaveAttribute("aria-current", "page");

    const chat = window.getByRole("region", { name: "Chat with Dev", exact: true });

    await expect(chat.getByRole("heading", { name: "Start a chat with Dev" })).toBeVisible();
    await expect(chat).toContainText("Implements features and fixes bugs across the codebase.");
    await expect(window.getByRole("button", { name: "Start mission" })).toHaveCount(0);

    const agentSidebar = window.getByRole("complementary", { name: "Agent sidebar", exact: true });
    const toggle = window.getByRole("button", { name: "Agent sidebar", exact: true });

    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(agentSidebar).toHaveCount(0);

    await toggle.click();
    await agentSidebar.getByRole("tab", { name: "Details", exact: true }).click();

    await expect(agentSidebar).toContainText("Default, Fixture Opus");
    await expect(agentSidebar).toContainText("Every Project, and missions outside Projects");
    await expect(agentSidebar).toContainText("Follows the mission’s approval mode");
    await expect(agentSidebar.getByRole("link", { name: "Edit agent", exact: true })).toBeVisible();
    await expect(
      agentSidebar.getByRole("button", { name: "Delete agent", exact: true }),
    ).toBeVisible();

    await desktop.screenshot(test.info().outputPath("agent-sidebar-details.png"));
    await toggle.click();

    await expect(agentSidebar).toHaveCount(0);

    await window.getByRole("heading", { level: 1 }).getByRole("button").click();

    const agentPopover = window.getByRole("dialog", { name: "Dev", exact: true });

    await expect(agentPopover).toContainText("Default, Fixture Opus");
    await expect(agentPopover).toContainText("Follows the mission");

    await desktop.screenshot(test.info().outputPath("agent-popover.png"));
    await window.keyboard.press("Escape");

    await expect(agentPopover).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("agent-chat-empty.png"));

    const form = window.getByRole("form", { name: "Message Dev", exact: true });
    const composer = form.getByLabel("Message", { exact: true });

    await composer.click();
    await window.keyboard.type("warm up fixture:agent-warm-up");
    await window.keyboard.press("Enter");
    await fixture.server.waiting("warm-up");

    await expect(devRow).toHaveAccessibleDescription("Working");
    await expect(form.getByRole("button", { name: "Stop agent", exact: true })).toBeEnabled();

    const working = chat.getByRole("button", { name: "Dev is working", exact: true });

    await expect(working).toContainText(/\d+\.\ds/);

    await working.click();

    await expect(window.getByText("No missions running", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("agent-chat-working.png"));
    await window.keyboard.press("Escape");

    await expect(window.getByText("No missions running", { exact: true })).toHaveCount(0);

    const owned = await request(window, {
      type: "start-mission",
      projectId: project.projectId,
      agentAccountId: account.id,
      ownerBotId: devId(project),
      mode: "checkout",
      prompt: "Simmer the stock fixture:agent-mission",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "auto",
    });

    if (owned.type !== "mission-started") throw new Error("Expected Dev's mission");
    await fixture.server.waiting("agent-mission");
    await working.click();

    const runningMissions = window.getByRole("dialog", { name: "Missions Dev is running" });

    await expect(runningMissions.getByRole("listitem")).toHaveCount(1);

    await desktop.screenshot(test.info().outputPath("agent-chat-missions.png"));
    await window.keyboard.press("Escape");

    await sidebar.getByRole("link", { name: "New mission", exact: true }).click();
    fixture.server.release("warm-up");

    await expect(devRow).toHaveAccessibleDescription("Unread replies");

    await desktop.screenshot(
      test.info().outputPath("agent-row-unread.png"),
      window.locator('[data-slot="sidebar-container"]'),
    );

    await devRow.click();

    const replies = window.getByRole("article", { name: "Dev message", exact: true });

    await expect(replies.last()).toContainText("Kitchen is warm.");
    await expect(devRow).not.toHaveAccessibleDescription("Unread replies");
    await expect(working).toContainText(/\d+\.\ds|\dm/);

    fixture.server.release("agent-mission");

    const ready = chat.getByRole("button", { name: "Dev is ready", exact: true });

    await expect(ready).toBeVisible();

    await ready.click();

    await expect(window.getByText("No missions running", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("agent-chat-ready.png"));
    await window.keyboard.press("Escape");

    expect(
      fixture.server
        .conversationRequests()
        .filter((modelRequest) => lastUserText(modelRequest).includes("fixture:agent-warm-up"))
        .every((modelRequest) => systemOf(modelRequest).includes("This is your own chat in Chef")),
      "the page talks to Dev's own chat",
    ).toBe(true);

    const opened = await request(window, { type: "agent-chat", botId: devId(project) });

    if (opened.type !== "agent-chat-state" || !opened.threadId)
      throw new Error("Expected Dev's chat");

    const mission = await request(window, {
      type: "thread",
      missionId: started.missionId,
      after: 0,
    });

    if (mission.type !== "thread-state") throw new Error("Expected the mission");

    await desktop.close();
    await desktop.stopDaemon();
    execFileSync("node", [
      "--input-type=module",
      "-e",
      seedOlderRunsScript,
      path.join(desktop.dataDirectory, "chef.sqlite"),
      opened.threadId,
      started.missionId,
      String(olderRuns),
    ]);

    ({ window } = await fixture.launch());
    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate((id) => {
      location.hash = `/agents/${id}`;
    }, devId(project));

    const transcript = window.getByRole("log", { name: "Messages", exact: true });
    const you = window.getByRole("article", { name: "You message", exact: true });
    const plated = window
      .getByRole("article", { name: "Dev message", exact: true })
      .filter({ hasText: "Dish plated." });

    await expect(you.last()).toContainText(`older message ${olderRuns}`);
    await expect(transcript.getByText("warm up fixture:agent-warm-up")).toHaveCount(0);

    const startedMission = { name: mission.mission.name, exact: true };

    await expect(transcript.getByRole("link", startedMission)).toHaveCount(0);

    const missionRow = (await openAgentWork(window)).getByRole("link", startedMission);

    await expect(missionRow).toBeVisible();
    await expect(window.getByRole("button", { name: "Load earlier messages" })).toBeVisible();

    await window
      .getByRole("region", { name: "Conversation transcript", exact: true })
      .press("Home");

    await expect(window.getByRole("button", { name: "Jump to latest", exact: true })).toBeVisible();

    await expect(transcript.getByText("warm up fixture:agent-warm-up")).toBeVisible();
    await expect(window.getByRole("button", { name: "Load earlier messages" })).toHaveCount(0);

    const message = window
      .getByRole("form", { name: "Message Dev", exact: true })
      .getByLabel("Message", { exact: true });

    await message.click();
    await window.keyboard.type("plate the dish fixture:agent-page");
    await window.keyboard.press("Enter");

    await expect(plated).toBeVisible({ timeout: 30_000 });
    await expect(message).toBeFocused();

    await desktop.screenshot(test.info().outputPath("agent-chat.png"));

    await window.reload();

    await expect(window.locator("#main-content")).toHaveAttribute("aria-busy", "false");
    await expect(you.last()).toContainText("plate the dish fixture:agent-page");
    await expect(plated).toBeVisible();

    await window.getByRole("button", { name: "Agent sidebar", exact: true }).click();

    await expect(window.getByRole("tab", { name: "Missions", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await desktop.screenshot(test.info().outputPath("agent-sidebar-missions.png"));
    await window.getByRole("tab", { name: "Activity", exact: true }).click();

    await expect(window.getByRole("region", { name: "Overview", exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("agent-sidebar-activity.png"));

    await window
      .getByRole("region", { name: "Agent work", exact: true })
      .getByRole("link", { name: mission.mission.name, exact: true })
      .click();

    await expect(window).toHaveURL(new RegExp(`#/missions/${started.missionId}$`));
  });
});

test("typing @ in an agent's chat offers the projects it is attached to first, then the others, and sends the one picked", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      (modelRequest) =>
        modelRequest.kind === "conversation" &&
        lastUserText(modelRequest).includes("fixture:project-mention"),
      () => ({ text: "Project read." }),
    );

    const { window } = await fixture.launch();

    await createTeam(window);

    const created: Array<Extract<Reply, { type: "project-created" }>> = [];

    for (const name of ["Bakery", "Cellar", "Dairy", "Garden", "Larder", "Pantry"]) {
      const project = await request(window, { type: "create-project", name, sources: [] });

      if (project.type !== "project-created") throw new Error("Expected a real Project");
      created.push(project);
    }

    const listed = await request(window, { type: "snapshot" });

    if (listed.type !== "snapshot") throw new Error("Expected the snapshot");
    const hidden = listed.snapshot.projects.at(-1)!;
    const botId = devId(created[0]!);

    const updated = await request(window, {
      type: "update-bot",
      botId,
      availability: { type: "selected-projects", projectIds: [hidden.id] },
    });

    expect(updated.type).toBe("snapshot");

    await window.evaluate((id) => {
      location.hash = `/agents/${id}`;
    }, botId);

    const form = window.getByRole("form", { name: "Message Dev", exact: true });

    await form.getByLabel("Message", { exact: true }).click();
    await window.keyboard.type("Read @");

    const suggestions = window.getByRole("listbox", { name: "Context suggestions", exact: true });
    const projects = suggestions.getByRole("group", { name: "Projects", exact: true });

    await expect(projects.getByRole("option")).toHaveCount(4);
    await expect(projects.getByRole("option").first()).toContainText(hidden.name);
    await expect(suggestions.getByRole("group", { name: "Agents", exact: true })).toBeVisible();

    await projects.getByRole("option").first().scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("agent-chat-mentions.png"));

    await projects.getByRole("option").first().click();
    await window.keyboard.type("fixture:project-mention");
    await window.keyboard.press("Enter");

    await expect(
      window.getByRole("article", { name: "Dev message", exact: true }).last(),
    ).toContainText("Project read.", { timeout: 30_000 });

    const sent = fixture.server
      .conversationRequests()
      .find((modelRequest) => lastUserText(modelRequest).includes("fixture:project-mention"));

    expect(sent && lastUserText(sent)).toContain(
      `means the Chef Project "${hidden.name}" (id ${hidden.id})`,
    );
  });
});

function devId(project: Extract<Reply, { type: "project-created" }>): string {
  const dev = project.snapshot.bots.find((bot) => bot.name === "Dev");

  if (!dev) throw new Error("Expected the created agent Dev");

  return dev.id;
}
