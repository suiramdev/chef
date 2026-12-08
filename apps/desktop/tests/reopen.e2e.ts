import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { choosePi, withPiDesktop } from "./pi-fixture";
import { lastUserText } from "./pi-model-server";

type Frame = {
  thread?: { distance: number; messages: number };
  terminal?: { rows: string; shown: boolean; inputDisabled: boolean };
};

const reply = (turn: number) =>
  Array.from(
    { length: 30 },
    (_, index) =>
      `Turn ${turn} paragraph ${index}: a durable answer with \`inline code\` and **bold** text.\n\n` +
      (index % 6 === 0 ? `\`\`\`ts\nconst value = ${index};\nconsole.log(value);\n\`\`\`\n\n` : ""),
  ).join("") + `Last line of turn ${turn}.`;

// SAFETY: samples at the start of every frame, from before the action until the target has been on screen for a few frames, so a view that is not positioned before its first frame fails the test.
async function framesAround(
  window: Page,
  action: () => Promise<void>,
  target: "thread" | "terminal",
): Promise<Frame[]> {
  const recorded = window.evaluate(
    (watched) =>
      new Promise<Frame[]>((resolve) => {
        const frames: Frame[] = [];
        let seen = 0;
        const shown = (element: Element) =>
          element.clientHeight > 0 && !element.closest("[hidden], [inert]");

        const sample = () => {
          const frame: Frame = {};
          const transcript = Array.from(
            document.querySelectorAll<HTMLElement>('section[aria-label="Conversation transcript"]'),
          ).find(shown);

          if (transcript)
            frame.thread = {
              distance: transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight,
              messages: transcript.querySelectorAll('article[data-slot="message"]').length,
            };

          const terminal = Array.from(document.querySelectorAll<HTMLElement>(".xterm")).find(shown);

          if (terminal)
            frame.terminal = {
              rows: Array.from(terminal.querySelectorAll(".xterm-rows > div"))
                .map((row) => row.textContent ?? "")
                .join("\n"),
              shown: getComputedStyle(terminal.parentElement ?? terminal).opacity !== "0",
              inputDisabled: terminal.querySelector("textarea")?.disabled ?? true,
            };

          frames.push(frame);

          if (watched === "terminal" ? frame.terminal?.shown : frame.thread?.messages) seen++;
          if (seen >= 12) resolve(frames);
          else requestAnimationFrame(sample);
        };

        requestAnimationFrame(sample);
      }),
    target,
  );

  await action();

  return recorded;
}

function expectThreadAtLatest(frames: Frame[]) {
  const shown = frames.flatMap((frame) =>
    frame.thread && frame.thread.messages > 0 ? [frame.thread] : [],
  );

  expect(shown.length).toBeGreaterThan(0);
  expect(shown.map((frame) => Math.max(0, Math.round(frame.distance)))).toEqual(shown.map(() => 0));
}

function expectTerminalAtLatest(frames: Frame[], marker: string) {
  const shown = frames.flatMap((frame) => (frame.terminal?.shown ? [frame.terminal] : []));

  expect(shown.length).toBeGreaterThan(0);
  expect(shown.map((frame) => frame.rows.includes(marker))).toEqual(shown.map(() => true));
  expect(shown.map((frame) => frame.inputDisabled)).toEqual(shown.map(() => false));
}

test("a reopened Thread or terminal shows its latest content from its first frame, with input ready", async () => {
  test.setTimeout(180_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script("Reopen turn ", (request) => ({
      chunks: [reply(Number(/Reopen turn (\d+)/.exec(lastUserText(request))?.[1]))],
    }));

    const repository = path.join(desktop.directory, "repository");
    const git = (...args: string[]) => execFileSync("git", ["-C", repository, ...args]);
    await mkdir(repository, { recursive: true });
    git("init", "--initial-branch=main");
    await writeFile(path.join(repository, "README.txt"), "Fixture\n");
    git("add", "README.txt");
    git(
      "-c",
      "user.name=Chef test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      "commit",
      "-m",
      "Fixture",
    );

    const environment = { SHELL: "/bin/sh", ENV: "/dev/null", BASH_ENV: "/dev/null" };
    let { window } = await pi.launch(environment);

    await window.evaluate(
      (source) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Reopen",
          sources: [{ type: "local", path: source }],
        }),
      repository,
    );

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await choosePi(window, window, pi.modelName);
    await window.getByLabel("Prompt", { exact: true }).fill("Reopen turn 1");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    const transcript = window.getByRole("region", { name: "Conversation transcript", exact: true });
    const complete = window.getByRole("status").filter({ hasText: /^Response complete$/ });

    await expect(transcript).toContainText("Last line of turn 1.");
    await expect(complete).toBeVisible();

    for (const turn of [2, 3]) {
      await window.getByLabel("Message", { exact: true }).fill(`Reopen turn ${turn}`);
      await window.getByRole("button", { name: "Send message", exact: true }).click();

      await expect(transcript).toContainText(`Last line of turn ${turn}.`);
      await expect(complete).toBeVisible();
      await expect(window.getByRole("button", { name: "Jump to latest" })).toHaveCount(0);
    }

    const missionRoute = await window.evaluate(() => location.hash);
    // SAFETY: the conversation always shows; the terminal opens and closes in the side panel.
    const rail = () => window.getByRole("navigation", { name: "Side panels", exact: true });
    const threadTab = () => ({
      click: async () => {
        const close = window.getByRole("button", { name: "Close Terminal", exact: true });

        if ((await close.count()) > 0) await close.click();
      },
    });

    const terminalTab = () => rail().getByRole("button", { name: "Terminal", exact: true });
    const terminalInput = () =>
      window.getByRole("textbox", { name: "Terminal input", exact: true });

    await terminalTab().click();

    await expect(terminalInput()).toBeEnabled();

    await terminalInput().pressSequentially("seq 1 3000; echo REOPEN_$((40+2))");
    await terminalInput().press("Enter");

    await expect(window.locator(".xterm-rows")).toContainText("REOPEN_42");

    const marker = "REOPEN_42";
    const showRoute = (route: string) =>
      window.evaluate((hash) => {
        location.hash = hash;
      }, route);

    expectThreadAtLatest(await framesAround(window, () => threadTab().click(), "thread"));
    expectTerminalAtLatest(
      await framesAround(window, () => terminalTab().click(), "terminal"),
      marker,
    );

    expectThreadAtLatest(await framesAround(window, () => threadTab().click(), "thread"));

    await showRoute("/drafts");

    await expect(transcript).toBeHidden();

    expectThreadAtLatest(await framesAround(window, () => showRoute(missionRoute), "thread"));

    await terminalTab().click();
    await showRoute("/drafts");

    await expect(terminalInput()).toBeHidden();

    expectTerminalAtLatest(
      await framesAround(window, () => showRoute(missionRoute), "terminal"),
      marker,
    );

    await threadTab().click();
    await desktop.close();
    ({ window } = await pi.launch(environment));

    expectThreadAtLatest(await framesAround(window, () => showRoute(missionRoute), "thread"));
    expectTerminalAtLatest(
      await framesAround(window, () => terminalTab().click(), "terminal"),
      marker,
    );

    await terminalInput().pressSequentially("echo AFTER_$((1+1))");
    await terminalInput().press("Enter");

    await expect(window.locator(".xterm-rows")).toContainText("AFTER_2");
  });
});
