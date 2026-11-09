import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { withDesktop } from "./desktop-fixture";
import { recordModelWire, type WireRequest } from "./model-wire-recorder";

// SAFETY: this showcase drives the real packaged app against live models: TypeSafe's Jev decides Auto effort and Claude Sonnet 5.5 (through OpenRouter or Anthropic), a model Pi marks supportsMidConvoEffort, runs the turns. It needs both API keys and network, so it is skipped unless both are set, keeping the default suite deterministic and offline. Run it after `bun run --cwd apps/desktop package` as `playwright test auto-effort-midturn.e2e.ts`; frames and the GIF land in AUTO_EFFORT_SHOT_DIR, or the test's output directory.
const JEV_API_KEY = process.env.JEV_API_KEY;
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

// SAFETY: Claude Sonnet 5.5 is marked supportsMidConvoEffort both on Anthropic's API and through OpenRouter; whichever key is set picks the route.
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

const execute = promisify(execFile);

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

// SAFETY: numbered frames of the whole flow, captured at each step and while waiting on the live models, so the GIF shows the run as it unfolds rather than only its end states.
function recorder(screenshot: (destination: string) => Promise<void>, directory: string) {
  let frame = 0;

  const capture = async () => {
    frame += 1;
    await screenshot(path.join(directory, `${String(frame).padStart(4, "0")}.png`));
  };

  return {
    capture,
    // SAFETY: polls the live run, one frame per pass, until the target shows or the timeout fails the step.
    until: async (target: Locator, timeout: number) => {
      const deadline = Date.now() + timeout;

      while (!(await target.isVisible())) {
        if (Date.now() > deadline)
          throw new Error(`Timed out after ${timeout}ms waiting for ${target.toString()}`);

        await capture();
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }

      await capture();
    },
  };
}

// SAFETY: one palette per GIF keeps the app's flat colors clean; frames hold ~1.2 s each so text stays readable.
async function assembleGif(frames: string, destination: string): Promise<void> {
  await execute("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    "0.8",
    "-pattern_type",
    "glob",
    "-i",
    path.join(frames, "*.png"),
    "-vf",
    "scale=1100:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4",
    destination,
  ]);
}

// SAFETY: what the daemon recorded about Auto for the open Mission: one classifier usage report per decision and every effort event, so a run without a visible change still shows whether Auto re-judged the turn.
async function auditEffort(window: Page): Promise<{
  classifierCalls: string[];
  decisions: number;
  efforts: string[];
  runs: number;
  changes: Array<{ reason: string; previous: string | null; effort: string; at: string }>;
}> {
  const missionId = /#\/missions\/([^/?]+)/.exec(window.url())?.[1];

  if (!missionId) throw new Error("Expected an open Mission");

  const state = await request(window, { type: "thread", missionId });

  if (state.type !== "thread-state") throw new Error(`Expected thread state: ${state.type}`);

  const decisions = state.events.flatMap((event) =>
    event.type === "run-usage" && event.phase === "metadata"
      ? (event.report?.models.map((model) => model.model) ?? [])
      : [],
  );

  const efforts = state.events.flatMap((event) =>
    event.type === "effort-changed"
      ? [`${event.reason}: ${event.previous ?? "none"} -> ${event.effort}`]
      : [],
  );

  // SAFETY: metadata usage also reports the title model once; Auto's classifier is the model reported for every decision, so the highest count is the number of Auto decisions.
  const counts = new Map<string, number>();

  for (const model of decisions) counts.set(model, (counts.get(model) ?? 0) + 1);

  return {
    classifierCalls: decisions,
    decisions: Math.max(0, ...counts.values()),
    efforts,
    runs: new Set(
      state.events.flatMap((event) => (event.type === "run-status" ? [event.runId] : [])),
    ).size,
    changes: state.events.flatMap((event) =>
      event.type === "effort-changed"
        ? [
            {
              reason: event.reason,
              previous: event.previous,
              effort: event.effort,
              at: event.createdAt,
            },
          ]
        : [],
    ),
  };
}

const lastMarker = (request: WireRequest | undefined) => request?.markers.at(-1) ?? null;

// SAFETY: the wire-level proof that the steer's effort change reached the turn that was already running: the requests of one session (one Pi agent loop) before and after the steer, the level each ran at, the fixed request-level effort and whether the earlier request is an unchanged prefix of the later one.
function steerProof(requests: readonly WireRequest[], steerText: string) {
  const steered = requests.find((request) =>
    request.messages.some((message) => message.includes(steerText)),
  );

  const session = steered
    ? requests.filter((request) => request.sessionId === steered.sessionId)
    : [];

  const before = session.filter((request) => steered && request.index < steered.index);
  const previous = before.at(-1);

  return {
    sessionRequests: session.map((request) => ({
      request: request.index,
      runsAt: lastMarker(request),
      requestLevelEffort: request.requestEffort,
      messages: request.messages.length,
      carriesSteer: request === steered,
      cacheReadTokens: request.cacheReadTokens,
    })),
    levelBeforeSteer: lastMarker(previous),
    levelAfterSteer: lastMarker(steered),
    requestLevelEffortFixed: new Set(session.map((request) => request.requestEffort)).size === 1,
    earlierRequestIsPrefix:
      previous !== undefined &&
      steered !== undefined &&
      previous.messages.every((message, index) => steered.messages[index] === message),
    cacheReadTokensAfterSteer: steered?.cacheReadTokens ?? null,
  };
}

// SAFETY: opens every collapsed agent activity panel in the thread, the way a user reveals the turn's thought process.
async function expandActivity(window: Page) {
  const collapsed = window.locator(
    'section[aria-label="Agent activity"] button[aria-expanded="false"]',
  );

  while ((await collapsed.count()) > 0) await collapsed.first().click();
}

test("Auto effort changes mid-turn on a steer and on a tool-failure streak, shown in the agent activity", async () => {
  test.skip(
    !JEV_API_KEY || !route,
    "Set JEV_API_KEY and OPENROUTER_API_KEY or ANTHROPIC_API_KEY to run the live mid-turn Auto-effort showcase.",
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

    // SAFETY: the GIF is assembled even when a live assertion fails, so a failed run still shows what the models did.
    try {
      const wire = await recordModelWire({ ...route.wire, dataDirectory: desktop.dataDirectory });

      closeWire = wire.close;

      const window = await desktop.launch({
        TYPESAFE_API_KEY: JEV_API_KEY,
        ...route.environment,
      });

      const film = recorder((destination) => desktop.screenshot(destination), frames);

      await window.emulateMedia({ reducedMotion: "reduce" });

      // SAFETY: a prompt sent while the agent works steers the running turn instead of queuing, which is the mid-turn path under test.
      expect(
        (
          await request(window, {
            type: "set-thread-settings",
            settings: { busyDelivery: "steer" },
          })
        ).type,
      ).toBe("snapshot");

      const created = await request(window, {
        type: "create-project",
        name: "Auto effort live",
        sources: [],
      });

      if (created.type !== "project-created") throw new Error("Expected a real Project");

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
        await film.capture();
        await window.getByRole("menuitemradio", { name: "Auto", exact: true }).click();

        await expect(effort).toHaveText("Auto");

        await form.getByLabel("Prompt", { exact: true }).fill(prompt);
        await film.capture();
        await form.getByRole("button", { name: "Start thread", exact: true }).click();

        await expect(window).toHaveURL(/#\/missions\//);

        await film.capture();
      };

      const chose = window.getByText(/^Auto chose .+ effort\.$/).first();

      // SAFETY: steer scenario — a mechanical task starts low, then the user widens it while the agent works.
      await startMission(
        "Run `sleep 60` in the shell, then list the files in the current directory. Keep your answer to one line.",
      );

      const chat = window.getByRole("form", { name: "Send message", exact: true });

      await expect(chat.getByRole("button", { name: "Stop agent", exact: true })).toBeEnabled({
        timeout: 120_000,
      });

      // SAFETY: a steer only reaches a turn whose engine session is open; while the run still prepares (Auto's first classification) it queues as a new run instead, so steer once the sleep tool runs.
      await film.until(
        window
          .locator('section[aria-label="Agent activity"]')
          .getByText(/1 tool/)
          .first(),
        180_000,
      );

      await film.capture();
      await chat
        .getByLabel("Message", { exact: true })
        .fill(
          "Change of plan: our scheduler's integration test only fails under load in CI and never locally. Work out which race could cause it before you answer.",
        );

      await film.capture();
      await chat.getByLabel("Message", { exact: true }).press("Enter");

      const steered = window.getByText(
        /^Auto (raised|lowered|set) effort .+ for your latest message\.$/,
      );

      await expandActivity(window);
      await film.until(chose, 120_000);

      for (let pass = 0; pass < 120 && !(await steered.isVisible()); pass++) {
        await expandActivity(window);
        await film.capture();
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }

      console.log(`Steer audit: ${JSON.stringify(await auditEffort(window))}`);

      await expect(steered, "Auto re-judged the steered turn and changed its effort").toBeVisible();

      await steered.scrollIntoViewIfNeeded();
      await film.capture();

      await expect(chat.getByRole("button", { name: "Stop agent", exact: true })).toHaveCount(0, {
        timeout: 300_000,
      });

      await expandActivity(window);
      await film.capture();

      const steerAudit = await auditEffort(window);
      const proof = {
        runsInMission: steerAudit.runs,
        effortEvents: steerAudit.changes,
        wire: steerProof(wire.requests, "Change of plan: our scheduler"),
      };

      await writeFile(path.join(output, "midturn-proof.json"), JSON.stringify(proof, null, 2));
      console.log(`Mid-turn proof: ${JSON.stringify(proof, null, 2)}`);

      const initial = steerAudit.changes.find((change) => change.reason === "initial");
      const steer = steerAudit.changes.find((change) => change.reason === "steer");

      // SAFETY: one run, so the steer never started a new prompt send; within its single Pi session the request before the steer ran at the first pick and the request carrying the steer ran at the new level, with an unchanged earlier prefix and a fixed request-level effort.
      expect(proof.runsInMission, "the steer stayed inside the running turn").toBe(1);
      expect(proof.wire.levelBeforeSteer).toBe(initial?.effort);
      expect(proof.wire.levelAfterSteer).toBe(steer?.effort);
      expect(proof.wire.requestLevelEffortFixed).toBe(true);
      expect(proof.wire.earlierRequestIsPrefix).toBe(true);

      // SAFETY: failure-streak scenario — reading three missing files fails three tool calls in a row (a shell command can be masked with `; echo $?`), which makes Auto re-judge the running turn; the sleep keeps the turn running while it decides.
      await startMission(
        "Verify the deploy health check. Use your read tool (not the shell) to read these three files, one read call each, in this order: ./health.ok, ./status/health.json, ./deploy/health.log. Then run `sleep 20` in the shell. Then report in one sentence what you found.",
      );

      const escalated = window.getByText(
        /^Auto (raised|lowered|set) effort .+ after repeated tool failures\.$/,
      );

      const running = window
        .getByRole("form", { name: "Send message", exact: true })
        .getByRole("button", { name: "Stop agent", exact: true });

      let settledPasses = 0;

      for (
        let pass = 0;
        pass < 200 && settledPasses < 3 && !(await escalated.isVisible());
        pass++
      ) {
        if (pass > 10 && (await running.count()) === 0) settledPasses += 1;

        await expandActivity(window);
        await film.capture();
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }

      const audit = await auditEffort(window);

      console.log(`Failure-streak audit: ${JSON.stringify(audit)}`);

      // SAFETY: three failed tool calls always make Auto re-judge the running turn (a second decision); whether the level changes is the classifier's call, so a change is shown when it happens but not required.
      expect(
        audit.decisions,
        "Auto re-judged the turn after three failed tool calls",
      ).toBeGreaterThanOrEqual(2);

      if (await escalated.isVisible()) await escalated.scrollIntoViewIfNeeded();

      await film.capture();

      await expect(
        window
          .getByRole("form", { name: "Send message", exact: true })
          .getByRole("button", { name: "Stop agent", exact: true }),
      ).toHaveCount(0, { timeout: 300_000 });

      await expandActivity(window);
      await film.capture();
    } finally {
      await closeWire();
      await assembleGif(frames, gif);
      console.log(`Auto mid-turn effort GIF: ${gif}`);
    }
  });
});
