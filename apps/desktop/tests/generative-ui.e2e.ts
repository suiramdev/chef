import { expect, test } from "@playwright/test";

import { choosePi, withPiDesktop } from "./pi-fixture";
import { lastUserText, messageText, steps } from "./pi-model-server";

test("a Pi reply renders OpenUI components in the thread and their actions continue it", async () => {
  test.setTimeout(180_000);
  await withPiDesktop(async (desktop, pi) => {
    const leak = `${pi.server.baseUrl}/chef-remote-image.png`;
    const program = [
      "root = Stack([title, table, chart, logo, actions])",
      'title = TextContent("Test results", "large-heavy")',
      'table = Table([Col("Suite", suites), Col("Failures", failures, "number")])',
      'chart = BarChart(suites, [Series("Failures", failures)])',
      'suites = ["api", "desktop"]',
      "failures = [0, 2]",
      `logo = Image("Remote logo", "${leak}")`,
      'actions = Buttons([Button("Rerun desktop", @ToAssistant("Rerun the desktop suite", {suite: "desktop"}), "primary"), Button("Explain", @ToAssistant("Explain the failures"), "secondary")])',
    ].join("\n");

    pi.server.script(
      "Summarize the test results",
      steps({
        chunks: [
          "Here are the results.\n\n```openui-lang\n",
          program.slice(0, 120),
          { delayMs: 150 },
          program.slice(120),
          "\n```\n\nTwo suites ran.",
        ],
      }),
    );

    let { window } = await pi.launch();
    const requested: string[] = [];

    window.on("request", (request) => requested.push(request.url()));
    await window.emulateMedia({ reducedMotion: "reduce" });

    const project = await window.evaluate(() =>
      globalThis.window.chef.request({
        type: "create-project",
        name: "Generative UI",
        sources: [],
      }),
    );

    if (project.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await choosePi(window);
    await window.getByLabel("Prompt", { exact: true }).fill("Summarize the test results");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    const complete = window.getByRole("status").filter({ hasText: /^Response complete$/ });
    const responses = window.getByRole("article", { name: "Pi message", exact: true });
    const prompts = window.getByRole("article", { name: "You message", exact: true });
    const generated = responses.first().getByRole("region", { name: "Generated interface" });

    // SAFETY: the first reply waits on Pi's first session start and the first load of OpenUI's chunk, both slow on a cold packaged app.
    await expect(complete).toBeVisible({ timeout: 30_000 });
    await expect(generated.getByText("Test results", { exact: true })).toBeVisible({
      timeout: 30_000,
    });

    await expect(generated.getByRole("cell", { name: "desktop", exact: true })).toBeVisible();
    await expect(responses.first().getByText("Here are the results.")).toBeVisible();
    await expect(responses.first().getByText("Two suites ran.")).toBeVisible();
    await expect(generated.getByText("Two suites ran.")).toHaveCount(0);
    await expect(responses.first().getByText("root = Stack")).toHaveCount(0);

    // SAFETY: the agent writes OpenUI Lang because Chef's system prompt describes the library the desktop renders.
    const instructions = (pi.server.conversationRequests()[0]?.messages ?? [])
      .filter((message) => message.role === "system" || message.role === "developer")
      .map(messageText)
      .join("\n");

    expect(instructions).toContain("openui-lang");
    expect(instructions).toContain("## Component Signatures");
    expect(instructions).toContain("BarChart(");

    // SAFETY: a generated interface never fetches a remote image, which could leak the transcript.
    expect(requested.filter((url) => url.startsWith(leak))).toEqual([]);
    await expect(generated.getByText("[Image: Remote logo]", { exact: true })).toBeVisible();

    await desktop.resize(1280, 1100);
    await generated.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("generative-ui-light.png"));
    await window.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await desktop.screenshot(test.info().outputPath("generative-ui-dark.png"));
    await window.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await desktop.resize(720, 700);
    await generated.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("generative-ui-narrow.png"));
    await desktop.resize(1280, 900);

    await expect(generated.getByRole("button", { name: "Explain", exact: true })).toBeVisible();

    const rerun = generated.getByRole("button", { name: "Rerun desktop", exact: true });

    await rerun.focus();
    await rerun.press("Enter");

    await expect(prompts).toHaveCount(2);
    await expect(prompts.last()).toContainText("Rerun the desktop suite");
    await expect(responses).toHaveCount(2);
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
        .getByRole("article", { name: "Pi message", exact: true })
        .first()
        .getByRole("region", { name: "Generated interface" })
        .getByRole("cell", { name: "desktop", exact: true }),
    ).toBeVisible();
  });
});
