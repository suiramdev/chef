import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { chooseModel, createTeam, fixtureModel, withModelDesktop } from "./model-fixture";
import { steps } from "./model-server";
import { openAgentWork, peekedThoughts, typingBubble } from "./thinking";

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

test("the chat shows only bubbles while an agent works: hovering over the typing bubble, or over an answer's thoughts button, peeks at the thinking, and the sidebar keeps every step", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(
    async (desktop, fixture) => {
      const repository = path.join(desktop.directory, "workspace");

      const shelf = path.join(repository, "shelf.txt");

      await commitRepository(repository, { "shelf.txt": "flour\nsugar\n" });

      fixture.server.decide((choices) => (choices.includes("high") ? "high" : (choices[0] ?? "")));

      fixture.server.script(
        "fixture:default-check",
        steps(
          { toolCall: { name: "bash", arguments: { command: "true" } } },
          { text: "Default agent checked." },
        ),
      );

      fixture.server.script(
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

      const { window } = await fixture.launch();

      await createTeam(window);

      await window.emulateMedia({ reducedMotion: "reduce" });

      const project = await request(window, {
        type: "create-project",
        name: "Pantry",
        sources: [{ type: "local", path: repository }],
      });

      if (project.type !== "project-created") throw new Error("Expected a Project");

      await window.getByRole("link", { name: "New mission", exact: true }).click();
      await chooseModel(window, window, fixture.modelName);
      await window
        .getByLabel("Prompt", { exact: true })
        .fill("Check the shelf. fixture:default-check");

      await window.getByRole("button", { name: "Start mission", exact: true }).click();

      const chefLog = window.getByRole("log", { name: "Messages", exact: true });
      const chefReply = chefLog.locator('article[data-from="assistant"]').last();

      await expect(chefReply).toContainText("Default agent checked.", { timeout: 30_000 });

      await expect(chefLog.getByText(/^Thought for /)).toHaveCount(0);

      await desktop.screenshot(test.info().outputPath("chain-of-thought-bubble.png"));

      const lead = project.snapshot.bots.find((bot) => bot.name === "Lead");
      const account = project.snapshot.agentAccounts.find((item) => item.harnessId === "chef");

      if (!lead || !account)
        throw new Error("Expected the created Lead agent and the Chef account");

      const started = await request(window, {
        type: "start-mission",
        projectId: project.projectId,
        agentAccountId: account.id,
        ownerBotId: lead.id,
        mode: "checkout",
        prompt: "Stock the shelf. fixture:cot",
        context: { mentions: [], attachmentIds: [] },
        model: fixture.model,
        effort: null,
        effortAuto: true,
        approvalMode: "auto",
      });

      if (started.type !== "mission-started") throw new Error("Expected Lead's mission");

      await window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, started.missionId);

      const log = window.getByRole("log", { name: "Messages", exact: true });
      const typing = typingBubble(log);
      const peek = peekedThoughts(window);

      await fixture.server.waiting("cot");

      await expect(typing).toHaveAccessibleName("Lead is working: Thinking. Show thoughts");
      await expect(log).not.toContainText("Thinking");
      await expect(log.locator('[data-slot="message-bubble"]')).toHaveCount(2);

      await desktop.screenshot(test.info().outputPath("chain-of-thought-live.png"));

      await typing.hover();

      await expect(peek).toContainText("Tell the user what is stocked.");
      await expect(peek).toContainText(/Thinking\s*\d+s/);

      await window.mouse.move(0, 0);

      await expect(peek).toHaveCount(0);

      await typing.focus();
      await window.keyboard.press("Enter");

      await expect(peek).toContainText("Tell the user what is stocked.");

      await desktop.screenshot(test.info().outputPath("chain-of-thought-peek.png"));
      await window.keyboard.press("Escape");

      await expect(peek).toHaveCount(0);

      fixture.server.release("cot");

      const entries = log.locator(":scope > article");

      await expect(entries).toHaveCount(2, { timeout: 30_000 });
      await expect(entries.nth(0)).toHaveAttribute("data-from", "user");
      await expect(entries.nth(1)).toContainText("The shelf is stocked.");
      await expect(typing).toHaveCount(0);
      await expect(log).not.toContainText("Tell the user what is stocked.");

      await entries.nth(1).hover();
      await entries.nth(1).getByRole("button", { name: "Show thoughts", exact: true }).hover();

      await expect(peek).toContainText(
        /Thought for [^]*Check the shelf list first\.[^]*Tell the user what is stocked\./,
      );

      await window.mouse.move(0, 0);

      await expect(peek).toHaveCount(0);

      const work = await openAgentWork(window);
      const trace = work.locator('[data-slot="run-trace"]');
      const worked = trace.getByRole("button", { name: /^Thought for / });

      await expect(worked).toHaveAttribute("aria-expanded", "false");

      await worked.click();

      const rows = trace.locator('[data-slot="agent-trace-step"]');
      const row = (index: number) => rows.nth(index).getByRole("button").first();

      await expect(rows).toHaveCount(1);

      await trace
        .getByRole("button", {
          name: "Read 1 file, ran 1 command, used 1 tool, sent 1 message",
          exact: true,
        })
        .click();

      await expect(rows).toHaveCount(5);

      for (const item of await rows.all())
        await expect(item.getByRole("button").first()).toHaveAttribute("aria-expanded", "false");

      const effort = row(0);
      const read = row(1);
      const command = row(2);
      const tool = row(3);
      const message = row(4);

      await expect(effort).toHaveAccessibleName(/^Changed effort/);
      await expect(read).toHaveAccessibleName(/^Read shelf\.txt/);
      await expect(command).toHaveAccessibleName(/^Ran a command\s*true/);
      await expect(tool).toHaveAccessibleName(/^Used list_agents/);
      await expect(message).toHaveAccessibleName(/^Messaged Reviewer\s*The shelf holds/);

      await expect(read.locator('[data-slot="agent-trace-step-summary"]')).toHaveText(shelf);

      for (const opened of [effort, read, command, tool, message]) {
        await opened.click();

        await expect(opened).toHaveAttribute("aria-expanded", "true");
      }

      for (const opened of [effort, read, command, tool, message]) {
        await expect(opened).toHaveAttribute("aria-expanded", "true");
        await expect(opened.locator('[data-slot="agent-trace-step-summary"]')).toBeHidden();
      }

      const details = (opened: Locator) =>
        opened.locator("xpath=ancestor::li[1]").locator('[data-slot="agent-trace-step-body"]');

      await expect(details(effort)).toContainText(/New level\s*High/);
      await expect(details(effort)).toContainText(/Auto chose High effort\./);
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
    { models: [fixtureModel, { id: "fixture-haiku", name: "Fixture Haiku" }] },
  );
});
