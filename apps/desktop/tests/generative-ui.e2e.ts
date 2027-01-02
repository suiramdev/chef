import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { closeMissionSidebar } from "./mission-sidebar";
import { choosePi, withPiDesktop } from "./pi-fixture";
import {
  lastToolResult,
  lastUserText,
  messageText,
  steps,
  type PiModelRequest,
} from "./pi-model-server";
import { openAgentWork } from "./thinking";

const instructions = (request: PiModelRequest | undefined) =>
  (request?.messages ?? [])
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");

async function startMission(window: Page, prompt: string) {
  const project = await window.evaluate(() =>
    globalThis.window.chef.request({ type: "create-project", name: "Interfaces", sources: [] }),
  );

  if (project.type !== "project-created") throw new Error("Expected a real Project");
  await window.getByRole("link", { name: "New mission", exact: true }).click();
  await choosePi(window);
  await window.getByLabel("Prompt", { exact: true }).fill(prompt);
  await window.getByRole("button", { name: "Start mission", exact: true }).click();
}

async function chooseInterfaces(
  window: Page,
  mode: "Off" | "When asked" | "Auto",
  screenshot: (path: string) => Promise<void>,
) {
  const route = await window.evaluate(() => location.hash);

  await window.evaluate(() => {
    location.hash = "/settings/behavior";
  });

  const choice = window
    .getByRole("group", { name: "Show interfaces" })
    .getByRole("button", { name: mode, exact: true });

  await choice.focus();
  await choice.press("Enter");

  await expect(choice).toHaveAttribute("aria-pressed", "true");

  await screenshot(test.info().outputPath("interface-settings.png"));

  await window.evaluate((hash) => {
    location.hash = hash;
  }, route);
}

test("an agent shows validated, capped interfaces through show_ui, and their actions continue the thread", async () => {
  test.setTimeout(180_000);
  await withPiDesktop(async (desktop, pi) => {
    const leak = `${pi.server.baseUrl}/chef-remote-image.png`;
    const results = [
      "root = Stack([title, table, logo, actions])",
      'title = TextContent("Test results", "large-heavy")',
      'table = Table([Col("Suite", suites), Col("Failures", failures, "number")])',
      'suites = ["api", "desktop"]',
      "failures = [0, 2]",
      `logo = Image("Remote logo", "${leak}")`,
      'actions = Buttons([Button("Rerun desktop", @ToAssistant("Rerun the desktop suite", {suite: "desktop"}), "primary"), Button("Explain", @ToAssistant("Explain the failures"), "secondary")])',
    ].join("\n");

    const chart =
      'root = Stack([c])\nc = BarChart(["api", "desktop"], [Series("Failures", [0, 2])])';

    const show = (title: string, program: string, hold?: string) => ({
      toolCall: {
        name: "show_ui",
        arguments: { title, program },
        streamed: { pieces: 10, delayMs: 20, hold: hold ? { after: 6, name: hold } : undefined },
      },
    });

    const script = pi.server.script(
      "Show me the test results",
      steps(
        { toolCall: { name: "openui_reference", arguments: {} } },
        show("Broken", "root = Stak([])"),
        show("Test results", results, "streaming"),
        show("Failures chart", chart),
        show("One too many", chart),
        {
          text: "Two suites ran.\n\n```openui-lang\nroot = Stack([written])\n```",
        },
      ),
    );

    let { window } = await pi.launch();
    const requested: string[] = [];

    window.on("request", (request) => requested.push(request.url()));
    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(() =>
      globalThis.window.chef.request({
        type: "set-thread-settings",
        settings: { approvalMode: "auto", generativeUi: "auto" },
      }),
    );

    await startMission(window, "Show me the test results");

    const streaming = window.getByRole("region", { name: "Test results", exact: true });

    // SAFETY: held mid-call, the interface is already on screen, still busy and without its later statements, so no action can fire yet.
    await pi.server.waiting("streaming");

    await expect(streaming).toHaveAttribute("aria-busy", "true", { timeout: 30_000 });
    await expect(streaming.getByText("Test results", { exact: true })).toBeVisible({
      timeout: 30_000,
    });

    await expect(streaming.getByRole("button")).toHaveCount(0);
    await expect(window.getByText("“Broken” couldn't be shown.", { exact: true })).toHaveCount(0);

    const work = await openAgentWork(window);

    await expect(work.getByText("“Broken” couldn't be shown.", { exact: true })).toBeVisible();

    await closeMissionSidebar(window);

    await desktop.screenshot(test.info().outputPath("interface-streaming.png"));

    pi.server.release("streaming");

    const complete = window.getByRole("status").filter({ hasText: /^Response complete$/ });
    const responses = window.getByRole("article", { name: "Agent message", exact: true });
    const prompts = window.getByRole("article", { name: "You message", exact: true });
    const shown = window.getByRole("region", { name: "Test results", exact: true });

    // SAFETY: the first reply waits on Pi's first session start and the first load of OpenUI's chunk, both slow on a cold packaged app.
    await expect(complete).toBeVisible({ timeout: 30_000 });
    await expect(shown.getByRole("cell", { name: "desktop", exact: true })).toBeVisible({
      timeout: 30_000,
    });

    await expect(window.getByRole("region", { name: "Failures chart", exact: true })).toBeVisible();
    await expect(window.getByRole("region", { name: "Broken", exact: true })).toHaveCount(0);
    await expect(shown).toHaveAttribute("aria-busy", "false");
    await expect(window.getByRole("region", { name: "One too many", exact: true })).toHaveCount(0);
    await expect(window.getByText(/One too many/)).toHaveCount(0);
    await expect(shown.getByRole("button", { name: "Explain", exact: true })).toBeVisible();
    await expect(responses.last().getByText("Two suites ran.")).toBeVisible();
    // SAFETY: OpenUI Lang the agent writes in its text is only code; only show_ui renders an interface.
    await expect(responses.last().getByText("root = Stack([written])")).toBeVisible();
    await expect(window.getByText("show_ui")).toHaveCount(0);

    const [first, ...rest] = script.requests;
    const system = instructions(first);

    expect(first?.tools).toEqual(expect.arrayContaining(["show_ui", "openui_reference"]));
    expect(system).toContain("Default to text.");
    // SAFETY: the full reference stays out of the prompt until the agent asks for it.
    expect(system).not.toContain("## Component Signatures");
    expect(lastToolResult(rest[0]!)).toContain("## Component Signatures");
    expect(lastToolResult(rest[1]!)).toContain('Unknown component "Stak"');
    expect(lastToolResult(rest[2]!)).toContain("Shown to the user");
    expect(lastToolResult(rest[4]!)).toContain("already showed 2 interfaces");
    // SAFETY: an interface never fetches a remote image, which could leak the transcript.
    expect(requested.filter((url) => url.startsWith(leak))).toEqual([]);
    await expect(shown.getByText("[Image: Remote logo]", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("interfaces.png"));

    const rerun = shown.getByRole("button", { name: "Rerun desktop", exact: true });

    await rerun.focus();
    await rerun.press("Enter");

    await expect(prompts).toHaveCount(2);
    await expect(prompts.last()).toContainText("Rerun the desktop suite");
    await expect(complete).toBeVisible();

    const followUp = lastUserText(pi.server.conversationRequests().at(-1)!);

    expect(followUp).toContain("Rerun the desktop suite");
    expect(followUp).toContain('"suite": "desktop"');

    const route = await window.evaluate(() => location.hash);

    await desktop.close();
    await desktop.stopDaemon();
    ({ window } = await pi.launch());
    await window.evaluate((hash) => {
      location.hash = hash;
    }, route);

    await expect(
      window
        .getByRole("region", { name: "Test results", exact: true })
        .getByRole("cell", { name: "desktop", exact: true }),
    ).toBeVisible();

    await expect(window.getByRole("region", { name: "Failures chart", exact: true })).toBeVisible();
  });
});

test("interfaces default to when asked, and off removes the tools and the instructions", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await startMission(window, "Where is the flour?");

    const complete = window.getByRole("status").filter({ hasText: /^Response complete$/ });

    await expect(complete).toBeVisible({ timeout: 30_000 });

    const asked = pi.server.conversationRequests().at(-1);

    expect(asked?.tools).toEqual(expect.arrayContaining(["show_ui", "openui_reference"]));
    expect(instructions(asked)).toContain("Use show_ui only when the user explicitly asks");

    await chooseInterfaces(window, "Off", (path) => desktop.screenshot(path));

    const composer = window.getByLabel("Message", { exact: true });

    await composer.fill("And the sugar?");
    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(window.getByRole("article", { name: "Agent message", exact: true })).toHaveCount(
      2,
    );

    await expect(complete).toBeVisible();

    const off = pi.server.conversationRequests().at(-1);

    expect(lastUserText(off!)).toContain("And the sugar?");
    expect(off?.tools).not.toContain("show_ui");
    expect(off?.tools).not.toContain("openui_reference");
    expect(instructions(off)).not.toContain("Interfaces in Chef threads");
  });
});

test("an interface Pi shows between the messages it sends stays in place in the chat, outside its chain of thought", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const chart =
      'root = Stack([c])\nc = BarChart(["api", "desktop"], [Series("Failures", [0, 2])])';

    pi.server.script(
      "Chart the failures",
      steps(
        {
          toolCall: { name: "send_message", arguments: { text: "On it: charting the failures." } },
        },
        { toolCall: { name: "openui_reference", arguments: {} } },
        { toolCall: { name: "show_ui", arguments: { title: "Failures chart", program: chart } } },
        {
          toolCall: {
            name: "send_message",
            arguments: { text: "Only the desktop suite failed." },
          },
        },
        { text: "" },
      ),
    );

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await startMission(window, "Chart the failures");

    const log = window
      .getByRole("region", { name: "Conversation transcript", exact: true })
      .getByRole("log");

    const replies = log.locator('article[data-from="assistant"]');
    const chartRegion = log.getByRole("region", { name: "Failures chart", exact: true });

    await expect(replies).toHaveCount(2, { timeout: 30_000 });
    await expect(chartRegion.getByText("Failures", { exact: true })).toBeVisible({
      timeout: 30_000,
    });

    // SAFETY: the interface sits after the acknowledgement and before the final message, in the order Pi showed it.
    const order = await log.evaluate((element) => {
      const nodes = Array.from(
        element.querySelectorAll(
          'article[data-from="assistant"], section[aria-label="Failures chart"]',
        ),
      );

      return nodes.map((node) =>
        node.getAttribute("aria-label") === "Failures chart" ? "chart" : (node.textContent ?? ""),
      );
    });

    expect(order).toHaveLength(3);
    expect(order[0]).toContain("On it: charting the failures.");
    expect(order[1]).toBe("chart");
    expect(order[2]).toContain("Only the desktop suite failed.");
    await expect(log).not.toContainText("show_ui");
    await expect(log).not.toContainText("openui_reference");

    await replies.first().scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("interface-after-acknowledgement.png"));
    await replies.last().scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("interface-between-messages.png"));
  });
});
