import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

import type { ThreadEvent } from "@chef/domain";
import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { withDesktop } from "./desktop-fixture";
import { recordModelWire, type WireRequest } from "./model-wire-recorder";

const JEV_API_KEY = process.env.JEV_API_KEY;
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

const route = OPENROUTER_API_KEY
  ? {
      providerName: "OpenRouter",
      modelName: "Anthropic: Claude Sonnet 5.5",
      environment: { OPENROUTER_API_KEY },
      wire: {
        catalogFile: "openrouter.json",
        api: "anthropic-messages",
        modelId: "anthropic/claude-sonnet-5.5",
        provider: "openrouter",
        upstream: "https://openrouter.ai",
      },
    }
  : ANTHROPIC_API_KEY
    ? {
        providerName: "Anthropic",
        modelName: "Claude Sonnet 5.5",
        environment: { ANTHROPIC_API_KEY },
        wire: {
          catalogFile: "anthropic.json",
          api: "anthropic-messages",
          modelId: "claude-sonnet-5-5",
          provider: "anthropic",
          upstream: "https://api.anthropic.com",
        },
      }
    : undefined;

const secondsPerFrame = 1.25;
const pollInterval = 1500;
const holdOnResult = 3000;

const steerText =
  "Change of plan: our scheduler's integration test only fails under load in CI and never locally. Work out which race could cause it before you answer.";

const execute = promisify(execFile);

const taskFile = `# Crawls miss pages

\`node test/crawl.test.mjs\` reports crawls that miss pages. Make it pass reliably, without retries or extra sleeps, and run it to confirm.
`;

const queueSource = `export class WorkQueue {
  #pending = [];
  #active = 0;
  #waiters = [];

  constructor(concurrency = 2) {
    this.concurrency = concurrency;
  }

  push(task) {
    this.#pending.push(task);
    this.#pump();
  }

  #pump() {
    while (this.#active < this.concurrency && this.#pending.length > 0) {
      const task = this.#pending.shift();

      this.#active++;
      Promise.resolve()
        .then(task)
        .finally(() => {
          this.#active--;

          if (this.#active === 0 && this.#pending.length === 0)
            this.#waiters.splice(0).forEach((resolve) => resolve());

          this.#pump();
        });
    }
  }

  drained() {
    return this.#active === 0 && this.#pending.length === 0
      ? Promise.resolve()
      : new Promise((resolve) => this.#waiters.push(resolve));
  }
}
`;

const crawlerSource = `export async function crawl(queue, fetchLinks, start) {
  const seen = new Set([start]);
  const fetched = new Set();

  const visit = (url) => async () => {
    const links = await fetchLinks(url);

    fetched.add(url);

    for (const link of links)
      if (!seen.has(link)) {
        seen.add(link);
        setTimeout(() => queue.push(visit(link)), 0);
      }
  };

  queue.push(visit(start));
  await queue.drained();

  return fetched;
}
`;

const crawlTest = `import { crawl } from "../src/crawler.mjs";
import { WorkQueue } from "../src/queue.mjs";

const site = {
  "/": ["/a", "/b"],
  "/a": ["/a/1", "/a/2"],
  "/b": ["/b/1"],
  "/a/1": [],
  "/a/2": ["/deep"],
  "/b/1": [],
  "/deep": [],
};

const fetchLinks = (url) =>
  new Promise((resolve) => setTimeout(() => resolve(site[url]), Math.random() * 4));

let missed = 0;

for (let run = 0; run < 30; run++) {
  const fetched = await crawl(new WorkQueue(2), fetchLinks, "/");

  if (fetched.size !== Object.keys(site).length) missed++;
}

if (missed > 0) {
  console.error(\`\${missed}/30 crawls missed pages\`);
  process.exit(1);
}

console.log("30/30 crawls fetched every page");
`;

async function seedCrawlerRepository(repository: string): Promise<string> {
  await mkdir(path.join(repository, "src"), { recursive: true });
  await mkdir(path.join(repository, "test"), { recursive: true });
  await writeFile(path.join(repository, "TASK.md"), taskFile);
  await writeFile(path.join(repository, "src", "queue.mjs"), queueSource);
  await writeFile(path.join(repository, "src", "crawler.mjs"), crawlerSource);
  await writeFile(path.join(repository, "test", "crawl.test.mjs"), crawlTest);
  await writeFile(path.join(repository, "package.json"), '{ "type": "module" }\n');

  const git = (...args: string[]) =>
    execute("git", [
      "-C",
      repository,
      "-c",
      "user.name=Chef",
      "-c",
      "user.email=chef@example.invalid",
      ...args,
    ]);

  await git("init", "--initial-branch=main");
  await git("add", ".");
  await git("commit", "-m", "Crawler with a flaky test");

  return repository;
}

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function threadEvents(window: Page, missionId: string): Promise<ThreadEvent[]> {
  const collected: ThreadEvent[] = [];
  let cursor = 0;

  for (;;) {
    const reply = await request(window, { type: "thread", missionId, after: cursor });

    if (reply.type !== "thread-state") throw new Error(`Expected thread replay: ${reply.type}`);
    collected.push(...reply.events);

    if (reply.cursor >= reply.watermark) return collected;
    cursor = reply.cursor;
  }
}

function filmFrames(screenshot: (destination: string) => Promise<void>, directory: string) {
  let frame = 0;

  const capture = async () => {
    frame += 1;
    await screenshot(path.join(directory, `${String(frame).padStart(4, "0")}.png`));
  };

  return {
    capture,
    filmUntil: async (
      done: () => Promise<boolean>,
      timeout: number,
      eachPass: () => Promise<void> = async () => {},
    ) => {
      const deadline = Date.now() + timeout;

      while (!(await done()) && Date.now() <= deadline) {
        await eachPass();
        await capture();
        await sleep(pollInterval);
      }

      await capture();
    },
  };
}

async function assembleGif(frames: string, destination: string): Promise<void> {
  await execute("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    String(1 / secondsPerFrame),
    "-pattern_type",
    "glob",
    "-i",
    path.join(frames, "*.png"),
    "-vf",
    "scale=1100:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4",
    destination,
  ]);
}

async function auditEffort(window: Page) {
  const missionId = /#\/missions\/([^/?]+)/.exec(window.url())?.[1];

  if (!missionId) throw new Error("Expected an open Mission");

  const events = await threadEvents(window, missionId);

  return {
    autoDecisions: events.filter(
      (event) =>
        event.type === "run-usage" &&
        event.phase === "metadata" &&
        event.sessionId === null &&
        event.report !== null,
    ).length,
    runs: new Set(events.flatMap((event) => (event.type === "run-status" ? [event.runId] : [])))
      .size,
    completedAt: new Map(
      events.flatMap((event) =>
        event.type === "run-status" && event.status === "completed"
          ? [[event.runId, event.createdAt] as const]
          : [],
      ),
    ),
    changes: events.flatMap((event) =>
      event.type === "effort-changed"
        ? [
            {
              reason: event.reason,
              previous: event.previous,
              effort: event.effort,
              note: event.note,
              runId: event.runId,
              at: event.createdAt,
            },
          ]
        : [],
    ),
  };
}

const effortInForce = (request: WireRequest | undefined) => request?.effortMessages.at(-1) ?? null;

function steerProof(requests: readonly WireRequest[]) {
  const steered = requests.find((request) =>
    request.messages.some((message) => message.includes(steerText.slice(0, 40))),
  );

  const session = steered
    ? requests.filter((request) => request.sessionId === steered.sessionId)
    : [];

  const previous = session.filter((request) => steered && request.index < steered.index).at(-1);

  return {
    sessionRequests: session.map((request) => ({
      request: request.index,
      runsAt: effortInForce(request),
      requestLevelEffort: request.requestEffort,
      messages: request.messages.length,
      carriesSteer: request === steered,
      cacheReadTokens: request.cacheReadTokens,
    })),
    levelBeforeSteer: effortInForce(previous),
    levelAfterSteer: effortInForce(steered),
    requestLevelEffortFixed: new Set(session.map((request) => request.requestEffort)).size === 1,
    earlierRequestIsPrefix:
      previous !== undefined &&
      steered !== undefined &&
      previous.messages.every((message, index) => steered.messages[index] === message),
    cacheReadTokensAfterSteer: steered?.cacheReadTokens ?? null,
  };
}

async function expandActivity(window: Page) {
  const collapsed = window
    .locator(
      'section:is([aria-label="Agent activity"], [aria-label="Delegated mission"]) button[aria-expanded="false"]',
    )
    .filter({ visible: true });

  while ((await collapsed.count()) > 0) await collapsed.first().click();
}

const visible = (target: Locator) => () => target.isVisible();

test("Auto effort changes mid-turn on a steer and on a tool-failure streak, shown in the agent activity", async () => {
  test.skip(
    !JEV_API_KEY || !route,
    "Live showcase: set JEV_API_KEY and OPENROUTER_API_KEY or ANTHROPIC_API_KEY, package the app (`bun run --cwd apps/desktop package`), then run it; frames and the GIF go to AUTO_EFFORT_SHOT_DIR or the test output.",
  );

  if (!route) return;

  test.setTimeout(600_000);

  await withDesktop(async (desktop) => {
    const output =
      process.env.AUTO_EFFORT_SHOT_DIR ?? test.info().outputPath("auto-effort-midturn");

    const frames = path.join(output, "frames");

    await mkdir(frames, { recursive: true });

    const gif = path.join(output, "auto-effort-midturn.gif");

    let closeWire = async () => {};

    try {
      const wire = await recordModelWire({ ...route.wire, dataDirectory: desktop.dataDirectory });

      closeWire = wire.close;

      const window = await desktop.launch({
        TYPESAFE_API_KEY: JEV_API_KEY,
        ...route.environment,
      });

      const { capture, filmUntil } = filmFrames(
        (destination) => desktop.screenshot(destination),
        frames,
      );

      await window.emulateMedia({ reducedMotion: "reduce" });

      expect(
        (
          await request(window, {
            type: "set-thread-settings",
            settings: { busyDelivery: "steer" },
          })
        ).type,
        "messages sent while the agent works steer its running turn",
      ).toBe("snapshot");

      const repository = await seedCrawlerRepository(path.join(desktop.directory, "crawler"));
      const created = await request(window, {
        type: "create-project",
        name: "Auto effort live",
        sources: [{ type: "local", path: repository }],
      });

      if (created.type !== "project-created") throw new Error("Expected a real Project");

      const chat = window.getByRole("form", { name: "Send message", exact: true });
      const stopAgent = chat.getByRole("button", { name: "Stop agent", exact: true });

      const filmTurnToEnd = () =>
        filmUntil(
          async () => (await stopAgent.count()) === 0,
          300_000,
          () => expandActivity(window),
        );

      const startMission = async (prompt: string) => {
        await window.getByRole("link", { name: "New mission", exact: true }).click();

        const form = window.getByRole("form", { name: "New mission", exact: true });
        const harness = form.getByRole("button", { name: /^Model: / });

        await harness.click();

        const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
        const option = picker.getByRole("option", { name: route.modelName, exact: true });
        const provider = picker.getByRole("button", { name: new RegExp(`^${route.providerName}`) });

        await expect(option.or(provider).first()).toBeVisible({ timeout: 60_000 });

        if (!(await option.isVisible())) await provider.click();
        await option.click();

        await expect(harness).toHaveAccessibleName(
          `Model: ${route.providerName}, ${route.modelName}`,
        );

        const effort = form.getByRole("button", { name: /^Model options:/ });

        await effort.click();
        await capture();
        await window.getByRole("menuitemradio", { name: "Auto", exact: true }).click();

        await expect(effort).toHaveText("Auto");

        await form.getByLabel("Prompt", { exact: true }).fill(prompt);
        await capture();
        await form.getByRole("button", { name: "Start thread", exact: true }).click();

        await expect(window).toHaveURL(/#\/missions\//);

        await capture();
      };

      await test.step("a steer raises effort inside the running turn", async () => {
        await startMission(
          "Run `sleep 60` in the shell, then list the files in the current directory. Keep your answer to one line.",
        );

        await expect(stopAgent).toBeEnabled({ timeout: 120_000 });

        const sessionOpen = window
          .locator('section[aria-label="Agent activity"]')
          .getByText(/1 tool/)
          .first();

        await filmUntil(visible(sessionOpen), 180_000);

        await expect(sessionOpen, "the turn's engine session is open").toBeVisible();

        await chat.getByLabel("Message", { exact: true }).fill(steerText);
        await capture();
        await chat.getByLabel("Message", { exact: true }).press("Enter");

        const chose = window.getByText(/^Auto chose .+ effort\.$/).first();
        const steered = window.getByText(
          /^Auto (raised|lowered|set) effort .+ for your latest message\.$/,
        );

        await filmUntil(visible(chose), 120_000, () => expandActivity(window));
        await filmUntil(visible(steered), 180_000, () => expandActivity(window));

        await expect(
          steered,
          "Auto re-judged the steered turn and changed its effort",
        ).toBeVisible();

        await steered.scrollIntoViewIfNeeded();
        await capture();
        await window.waitForTimeout(holdOnResult);

        await filmTurnToEnd();

        await expect(stopAgent).toHaveCount(0);

        await expandActivity(window);
        await steered.scrollIntoViewIfNeeded();
        await capture();
        await window.waitForTimeout(holdOnResult);

        const audit = await auditEffort(window);
        const proof = {
          runsInMission: audit.runs,
          effortEvents: audit.changes,
          wire: steerProof(wire.requests),
        };

        await writeFile(path.join(output, "midturn-proof.json"), JSON.stringify(proof, null, 2));
        console.log(`Mid-turn proof: ${JSON.stringify(proof, null, 2)}`);

        const initial = audit.changes.find((change) => change.reason === "initial");
        const steer = audit.changes.find((change) => change.reason === "steer");

        expect(proof.runsInMission, "the steer stayed inside the running turn").toBe(1);
        expect(proof.wire.levelBeforeSteer, "the request before the steer").toBe(initial?.effort);
        expect(proof.wire.levelAfterSteer, "the request carrying the steer").toBe(steer?.effort);
        expect(proof.wire.requestLevelEffortFixed, "the cached request level").toBe(true);
        expect(proof.wire.earlierRequestIsPrefix, "the cached prefix").toBe(true);
      });

      await test.step("three failed reads make Auto re-judge the running turn", async () => {
        await startMission(
          "Verify the deploy health check. Use your read tool (not the shell) to read these three files, one read call each, in this order: ./health.ok, ./status/health.json, ./deploy/health.log. Then run `sleep 20` in the shell. Then report in one sentence what you found.",
        );

        const escalated = window.getByText(
          /^Auto (raised|lowered|set) effort .+ after repeated tool failures\.$/,
        );

        let seenRunning = false;
        let passesSinceRunEnded = 0;

        const changedOrSettled = async () => {
          if (await escalated.isVisible()) return true;

          if ((await stopAgent.count()) > 0) {
            seenRunning = true;

            return false;
          }

          return seenRunning && ++passesSinceRunEnded > 3;
        };

        await filmUntil(changedOrSettled, 300_000, () => expandActivity(window));

        const audit = await auditEffort(window);

        console.log(`Failure-streak audit: ${JSON.stringify(audit)}`);

        expect(
          audit.autoDecisions,
          "Auto re-judged the turn after three failed tool calls; a level change is the classifier's call",
        ).toBeGreaterThanOrEqual(2);

        if (await escalated.isVisible()) await escalated.scrollIntoViewIfNeeded();

        await capture();

        await filmTurnToEnd();

        await expect(stopAgent).toHaveCount(0);

        await expandActivity(window);
        await capture();
      });

      await test.step("the agent raises its own effort when the task turns out open", async () => {
        const before = wire.requests.length;

        await startMission("Read TASK.md and do what it says.");

        const agentChange = window.getByText(/at the agent's request/).first();

        await filmUntil(
          async () => (await agentChange.isVisible()) || (await stopAgent.count()) === 0,
          300_000,
          () => expandActivity(window),
        );

        if (await agentChange.isVisible()) {
          await agentChange.scrollIntoViewIfNeeded();
          await capture();
          await window.waitForTimeout(holdOnResult);
        }

        await filmTurnToEnd();

        await expect(stopAgent).toHaveCount(0);

        const audit = await auditEffort(window);
        const initial = audit.changes.find((change) => change.reason === "initial");
        const agent = audit.changes.find((change) => change.reason === "agent");
        const mine = wire.requests.slice(before);
        const proof = {
          effortEvents: audit.changes,
          requests: mine.map((request) => ({
            request: request.index,
            runsAt: effortInForce(request),
            requestLevelEffort: request.requestEffort,
            cacheReadTokens: request.cacheReadTokens,
          })),
        };

        await writeFile(
          path.join(output, "agent-effort-proof.json"),
          JSON.stringify(proof, null, 2),
        );

        console.log(`Agent effort proof: ${JSON.stringify(proof)}`);

        console.log(
          agent
            ? `The agent asked on its own, and Auto set ${agent.effort}: ${agent.note ?? ""}`
            : `The agent did not ask; effort stayed at ${initial?.effort ?? "the default"}.`,
        );

        expect(audit.runs, "one running turn").toBe(1);
        expect(new Set(mine.map((request) => request.requestEffort)).size).toBe(1);
        expect(
          effortInForce(mine.at(-1)),
          "the turn's last request runs at the level the agent left it at",
        ).toBe(agent?.effort ?? initial?.effort);
      });

      await test.step("the agent chooses its child's effort when it delegates", async () => {
        const before = wire.requests.length;

        await startMission(
          "Read TASK.md, then hand the investigation to a child run with your delegate tool (tools: Read, Grep), and summarize its finding in two sentences.",
        );

        await filmTurnToEnd();

        await expect(stopAgent).toHaveCount(0);

        await expandActivity(window);

        const childStarted = window.getByText(/^(The agent set|Auto chose) .+/).last();

        if (await childStarted.isVisible()) await childStarted.scrollIntoViewIfNeeded();

        await capture();
        await window.waitForTimeout(holdOnResult);

        const audit = await auditEffort(window);
        const childStart = audit.changes.findLast((change) => change.previous === null);

        const mine = wire.requests.slice(before);
        const proof = {
          effortEvents: audit.changes,
          runs: audit.runs,
          requests: mine.map((request) => ({
            request: request.index,
            session: request.sessionId,
            runsAt: effortInForce(request),
          })),
        };

        await writeFile(
          path.join(output, "delegation-effort-proof.json"),
          JSON.stringify(proof, null, 2),
        );

        console.log(`Delegation effort proof: ${JSON.stringify(proof)}`);

        console.log(
          childStart?.reason === "agent"
            ? `The parent chose ${childStart.effort} for its child on its own.`
            : `The child inherited ${childStart?.effort ?? "the default"}.`,
        );

        const childStartedAt = Date.parse(childStart?.at ?? "");
        const childCompletedAt = Date.parse(audit.completedAt.get(childStart?.runId ?? "") ?? "");

        const childRequests = mine.filter(
          (request) => request.at >= childStartedAt && request.at <= childCompletedAt,
        );

        expect(audit.runs, "the parent and its child").toBe(2);
        expect(
          childRequests.some((request) => effortInForce(request) === childStart?.effort),
          "the child's requests ran at the level it started at",
        ).toBe(true);
      });
    } finally {
      await closeWire();
      await assembleGif(frames, gif);
      console.log(`Auto mid-turn effort GIF: ${gif}`);
    }
  });
});
