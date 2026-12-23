import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { choosePi, createTeam, withPiDesktop } from "./pi-fixture";
import { steps } from "./pi-model-server";

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function commitRepository(repository: string, files: Record<string, string>) {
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

  for (const [file, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(repository, file)), { recursive: true });
    await writeFile(path.join(repository, file), content);
  }

  git("init", "--initial-branch=main");
  git("add", ".");
  git("-c", "user.name=Chef", "-c", "user.email=chef@example.com", "commit", "-m", "Initial");
}

async function textStart(locator: Locator): Promise<number> {
  return locator.evaluate((node) => {
    const range = document.createRange();

    range.selectNodeContents(node);

    return range.getClientRects()[0]?.left ?? Number.NaN;
  });
}

async function expectLinedUp(trace: Locator, bubble: Locator) {
  const label = trace.getByText(/^Worked for /);
  const text = bubble.locator('[data-slot="message-content"] p').first();

  await expect(label).toBeVisible();
  await expect(text).toBeVisible();

  expect(Math.abs((await textStart(label)) - (await textStart(text)))).toBeLessThanOrEqual(1);
}

test("the chain of thought shows only the action in progress while the agent works, then folds every action into its own collapsible, above the agent's messages and lined up with their text", async () => {
  test.setTimeout(180_000);
  await withPiDesktop(
    async (desktop, pi) => {
      const repository = path.join(desktop.directory, "workspace");

      const shelf = path.join(repository, "shelf.txt");

      await commitRepository(repository, { "shelf.txt": "flour\nsugar\n" });

      pi.server.decide((choices) => (choices.includes("high") ? "high" : (choices[0] ?? "")));

      pi.server.script(
        "fixture:pi-check",
        steps(
          { toolCall: { name: "bash", arguments: { command: "true" } } },
          { text: "Pi checked." },
        ),
      );

      pi.server.script(
        "fixture:cot",
        steps(
          {
            chunks: [{ reasoning: "Check the shelf list first." }],
            toolCall: { name: "read", arguments: { path: shelf } },
          },
          { toolCall: { name: "bash", arguments: { command: "true" } } },
          { toolCall: { name: "list_agents", arguments: {} } },
          {
            toolCall: {
              name: "message_agent",
              arguments: { agent: "Reviewer", message: "The shelf holds flour and sugar." },
            },
          },
          {
            chunks: [{ reasoning: "Tell the user what is stocked." }, { hold: "cot" }],
            toolCall: { name: "send_message", arguments: { text: "The shelf is stocked." } },
          },
          { text: "" },
        ),
      );

      const { window } = await pi.launch({ OPENAI_API_KEY: "sk-fixture" });

      await createTeam(window);

      await window.emulateMedia({ reducedMotion: "reduce" });

      const project = await request(window, {
        type: "create-project",
        name: "Pantry",
        sources: [{ type: "local", path: repository }],
      });

      if (project.type !== "project-created") throw new Error("Expected a Project");

      await window.getByRole("link", { name: "New mission", exact: true }).click();
      await choosePi(window, window, pi.modelName);
      await window.getByLabel("Prompt", { exact: true }).fill("Check the shelf. fixture:pi-check");
      await window.getByRole("button", { name: "Start mission", exact: true }).click();

      const piLog = window.getByRole("log", { name: "Messages", exact: true });
      const piReply = piLog.locator('article[data-from="assistant"]').last();
      const piTrace = piLog.locator('[data-slot="run-trace"]');

      await expect(piReply).toContainText("Pi checked.", { timeout: 30_000 });
      await expect(piTrace).toHaveAttribute("data-indent", "bubble");

      await expectLinedUp(piTrace, piReply);
      await desktop.screenshot(test.info().outputPath("chain-of-thought-bubble.png"));

      const lead = project.snapshot.bots.find((bot) => bot.name === "Lead");
      const account = project.snapshot.agentAccounts.find((item) => item.harnessId === "pi");

      if (!lead || !account) throw new Error("Expected the created Lead agent and Pi");

      const started = await request(window, {
        type: "start-mission",
        projectId: project.projectId,
        agentAccountId: account.id,
        ownerBotId: lead.id,
        mode: "checkout",
        prompt: "Stock the shelf. fixture:cot",
        context: { mentions: [], attachmentIds: [] },
        model: pi.model,
        effort: null,
        effortAuto: true,
        approvalMode: "auto",
      });

      if (started.type !== "mission-started") throw new Error("Expected Lead's mission");

      await window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, started.missionId);

      const log = window.getByRole("log", { name: "Messages", exact: true });
      const trace = log.locator('[data-slot="run-trace"]');
      const live = trace.locator('[data-slot="agent-trace-live"]');

      await pi.server.waiting("cot");

      await expect(live).toBeVisible();
      await expect(live.getByRole("status")).toContainText(/^\S[^…]*…/);

      const kinds = live.getByRole("img", { name: /^Actions: / });

      for (const kind of [
        "effort changes",
        "thinking",
        "file reads",
        "commands",
        "tool calls",
        "messages to agents",
      ])
        await expect(kinds).toHaveAccessibleName(new RegExp(kind));

      const current = live.locator('[data-slot="agent-trace-step"]');

      await expect(current).toHaveCount(1);
      await expect(current).toContainText("Thinking");
      await expect(live.locator('[data-slot="thinking-preview"]')).toContainText(
        "Tell the user what is stocked.",
      );

      const liveToggle = live.locator('[data-slot="agent-trace-trigger"]');

      await expect(liveToggle).toHaveAttribute("aria-expanded", "false");

      await liveToggle.click();

      await expect(liveToggle).toHaveAttribute("aria-expanded", "true");
      await expect(current.nth(1)).toBeVisible();
      await expect(current.last()).toContainText("Thinking");

      await liveToggle.click();

      await expect(liveToggle).toHaveAttribute("aria-expanded", "false");
      await expect(current).toHaveCount(1);
      await expect(current).toContainText("Thinking");

      await expect(live).toContainText(/\d+\.\ds/);
      await expect(trace.getByRole("button", { name: /^Worked for / })).toHaveCount(0);

      await desktop.screenshot(test.info().outputPath("chain-of-thought-live.png"));

      pi.server.release("cot");

      const worked = trace.getByRole("button", { name: /^Worked for / });

      await expect(worked).toBeVisible({ timeout: 30_000 });
      await expect(worked).toHaveAttribute("aria-expanded", "false");
      await expect(worked).toContainText("+3");
      await expect(worked.locator('[data-slot="agent-trace-kinds"] svg')).toHaveCount(4);

      await desktop.screenshot(test.info().outputPath("chain-of-thought-kinds.png"), worked);

      const entries = log.locator(
        ':scope > article[data-slot="message"], :scope > section[data-slot="run-trace"]',
      );

      await expect(entries).toHaveCount(3);
      await expect(entries.nth(0)).toHaveAttribute("data-from", "user");
      await expect(entries.nth(1)).toHaveAttribute("data-slot", "run-trace");
      await expect(entries.nth(2)).toContainText("The shelf is stocked.");

      await expect(trace).toHaveAttribute("data-indent", "avatar");

      await expectLinedUp(trace, entries.nth(2));

      await worked.click();

      const rows = trace.locator('[data-slot="agent-trace-step"]');
      const row = (index: number) => rows.nth(index).getByRole("button").first();

      await expect(rows).toHaveCount(8);

      for (const item of await rows.all())
        await expect(item.getByRole("button").first()).toHaveAttribute("aria-expanded", "false");

      const effort = row(0);
      const thought = row(1);
      const read = row(2);
      const command = row(3);
      const tool = row(4);
      const message = row(5);

      await expect(effort).toHaveAccessibleName(/^Changed effort/);
      await expect(thought).toHaveAccessibleName(/^Thought\s*Check the shelf list first\./);
      await expect(read).toHaveAccessibleName(/^Read shelf\.txt/);
      await expect(command).toHaveAccessibleName(/^Ran a command\s*true/);
      await expect(tool).toHaveAccessibleName(/^Used list_agents/);
      await expect(message).toHaveAccessibleName(/^Messaged Reviewer\s*The shelf holds/);

      await expect(read.locator('[data-slot="agent-trace-step-summary"]')).toHaveText(shelf);

      const transcript = window.getByRole("region", {
        name: "Conversation transcript",
        exact: true,
      });

      for (const opened of [effort, thought, read, command, tool, message]) {
        await opened.click();

        await expect(opened).toHaveAttribute("aria-expanded", "true");
        await expect
          .poll(() =>
            transcript.evaluate(
              (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
            ),
          )
          .toBeLessThan(2);
      }

      for (const opened of [effort, thought, read, command, tool, message]) {
        await expect(opened).toHaveAttribute("aria-expanded", "true");
        await expect(opened.locator('[data-slot="agent-trace-step-summary"]')).toBeHidden();
      }

      const details = (opened: Locator) =>
        opened.locator("xpath=ancestor::li[1]").locator('[data-slot="agent-trace-step-body"]');

      await expect(details(effort)).toContainText(/New level\s*High/);
      await expect(details(effort)).toContainText(/Auto chose High effort\./);
      await expect(details(thought)).toContainText("Check the shelf list first.");
      await expect(details(read)).toContainText(`"path": "${shelf}"`);
      await expect(details(read)).toContainText("sugar");
      await expect(details(command)).toContainText(/Command\s*true/);
      await expect(details(command)).toContainText(/Output\s*\(no output\)/);
      await expect(details(tool)).toContainText(/Tool\s*list_agents/);
      await expect(details(tool)).toContainText("Reviewer");
      await expect(details(message)).toContainText(/To\s*Reviewer/);
      await expect(details(message)).toContainText("The shelf holds flour and sugar.");

      await command.click();

      await expect(command).toHaveAttribute("aria-expanded", "false");
      await expect(message).toHaveAttribute("aria-expanded", "true");

      await desktop.screenshot(test.info().outputPath("chain-of-thought-open.png"));

      await worked.click();

      await expect(worked).toHaveAttribute("aria-expanded", "false");
      await expect(rows.first()).toBeHidden();
    },
    { classifier: true },
  );
});
