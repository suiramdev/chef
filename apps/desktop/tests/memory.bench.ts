import { expect } from "@playwright/test";

import {
  archiveAll,
  profiled,
  progress,
  benchTest,
  createProject,
  createRepository,
  dumpEvents,
  heapSnapshots,
  navigate,
  pageTabs,
  record,
  request,
  sampler,
  selected,
  sendMessage,
  settle,
  sizes,
  snapshot,
  startMission,
  threadEvents,
  waitIdle,
  withBench,
  type Bench,
} from "./bench/harness";
import { doneGate, endMarker, serveBenchTurns, startGate, type StreamShape } from "./bench/load";

const streaming: StreamShape = {
  steps: 4,
  deltasPerStep: Number(process.env.CHEF_BENCH_DELTAS ?? 25),
  deltaChars: 240,
  delayMs: 60,
  alternateReasoning: false,
  toolOutputLines: 200,
  gate: true,
};

function percentile(values: readonly number[], fraction: number): number {
  const sorted = [...values].sort((left, right) => left - right);

  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0;
}

async function showTab(bench: Bench, index: number): Promise<number> {
  const tab = pageTabs(bench.window).nth(index);
  const started = performance.now();

  await tab.click();

  await expect(tab).toHaveAttribute("aria-selected", "true");

  await settle(bench.window);

  return performance.now() - started;
}

async function released(bench: Bench, missionIds: readonly string[]) {
  await archiveAll(bench, missionIds);
  await bench.probe.sample("released", { gc: true });
  bench.notes.survivingChildren = await bench.probe.daemonDescendants();
}

const quick: StreamShape = {
  ...streaming,
  steps: 1,
  deltasPerStep: 2,
  delayMs: 0,
  gate: false,
};

async function seedHistory(bench: Bench, projectId: string, count: number) {
  const missionIds: string[] = [];

  const parallel = Number(process.env.CHEF_BENCH_SEED_PARALLEL ?? 4);

  for (let batch = 0; batch < count; batch += parallel)
    missionIds.push(
      ...(await Promise.all(
        Array.from({ length: Math.min(parallel, count - batch) }, (_, index) =>
          startMission(bench, projectId, `BENCH h${batch + index}`),
        ),
      )),
    );

  await waitIdle(bench.window, count);

  for (const missionId of missionIds)
    await request(bench.window, { type: "set-mission-archived", missionId, archived: true });

  progress(`${count} archived missions seeded`);
}

async function concurrent(n: number, tabs: boolean, archived?: number) {
  const history = archived ?? 0;
  const scenario =
    archived !== undefined ? "history" : tabs ? "concurrent-tabs" : "concurrent-one-tab";

  const name = `${scenario}-${archived ?? n}`;

  await withBench(async (bench) => {
    const project = await createProject(bench.window);
    const tags = Array.from({ length: n }, (_, index) => `m${index}`);

    serveBenchTurns(bench.server, (tag) => (tag.startsWith("h") ? quick : streaming));
    await profiled(
      name,
      "seeding-daemon",
      bench,
      () => seedHistory(bench, project.id, history),
      "daemon",
    );

    await bench.probe.sample("baseline", { gc: true });
    const missionIds: string[] = [];

    for (const tag of tags) missionIds.push(await startMission(bench, project.id, `BENCH ${tag}`));
    progress(`${n} missions started`);
    await Promise.all(tags.map((tag) => bench.server.waiting(startGate(tag))));
    progress("all runs gated");

    for (const [index, missionId] of (tabs ? missionIds : missionIds.slice(0, 1)).entries()) {
      await navigate(bench.window, `/missions/${missionId}`);

      await expect(pageTabs(bench.window)).toHaveCount(index + 2);
    }

    await expect(pageTabs(bench.window)).toHaveCount(tabs ? n + 1 : 2);

    await bench.probe.sample("opened", { gc: true, resetWindow: true });
    progress("tabs opened");

    const stop = sampler(bench, "streaming");
    const switches: number[] = [];
    const started = performance.now();
    let done = false;
    const finished = Promise.all(tags.map((tag) => bench.server.waiting(doneGate(tag)))).then(
      () => {
        done = true;
      },
    );

    await profiled(name, "streaming", bench, async () => {
      for (const tag of tags) bench.server.release(startGate(tag));

      if (tabs)
        for (let index = 0; !done; index++) switches.push(await showTab(bench, 1 + (index % n)));

      await finished;
    });

    progress("all streams reached done");
    const streamedMs = performance.now() - started;

    await stop();
    await bench.probe.sample("peak", { resetWindow: true });
    await bench.probe.sample("peak-gc", { gc: true });
    await heapSnapshots(name, bench);

    for (const tag of tags) bench.server.release(doneGate(tag));
    await waitIdle(bench.window, history + n);
    await showTab(bench, 1);

    await expect(bench.window.getByText(endMarker(tags[0]!))).toBeVisible({ timeout: 120_000 });

    const idleSwitches: number[] = [];

    if (tabs)
      for (let index = 0; index < n; index++) idleSwitches.push(await showTab(bench, 1 + index));

    await bench.probe.sample("completed", { gc: true });
    bench.notes.eventsPerThread = await threadEvents(bench.window, missionIds[0]!);
    bench.notes.streamedMs = Math.round(streamedMs);
    bench.notes.switches = {
      count: switches.length,
      p50: Math.round(percentile(switches, 0.5)),
      p95: Math.round(percentile(switches, 0.95)),
      max: Math.round(Math.max(0, ...switches)),
    };

    bench.notes.idleSwitches = {
      p50: Math.round(percentile(idleSwitches, 0.5)),
      max: Math.round(Math.max(0, ...idleSwitches)),
    };

    await released(bench, missionIds);
    await record(name, bench, { scenario, n: archived ?? n, threads: n });
  });
}

for (const tabs of [false, true])
  for (const n of sizes([1, 5, 10, 25, 50])) {
    const scenario = tabs ? "concurrent-tabs" : "concurrent-one-tab";

    if (selected(scenario)) benchTest(`${scenario} N=${n}`, 1_800_000, () => concurrent(n, tabs));
  }

for (const history of (process.env.CHEF_BENCH_ARCHIVED ?? "0,250,1000").split(",").map(Number))
  if (selected("history"))
    benchTest(`history archived=${history} N=10`, 1_800_000, () => concurrent(10, false, history));

async function longTranscript(target: number, turns: number) {
  const name = `long-transcript-${target}${turns > 1 ? `x${turns}` : ""}`;

  await withBench(async (bench) => {
    const project = await createProject(bench.window);
    const deltasPerStep = 40;
    const steps = Math.max(2, Math.round(target / turns / (deltasPerStep * 2 + 4)));
    const last = `history${turns - 1}`;

    serveBenchTurns(bench.server, (tag) =>
      tag.startsWith("history")
        ? {
            steps,
            deltasPerStep,
            deltaChars: 320,
            delayMs: 0,
            alternateReasoning: true,
            toolOutputLines: 50,
            gate: false,
          }
        : { ...streaming, steps: 2, deltasPerStep: 50, gate: false },
    );

    await bench.probe.sample("baseline", { gc: true });
    const generatedAt = performance.now();
    const missionId = await startMission(bench, project.id, "BENCH history0");

    await waitIdle(bench.window, 1, 1_500_000);

    for (let turn = 1; turn < turns; turn++) {
      await sendMessage(bench, missionId, `BENCH history${turn}`);
      await waitIdle(bench.window, turn + 1, 1_500_000);
    }

    bench.notes.generateMs = Math.round(performance.now() - generatedAt);
    const beforeEvents = await threadEvents(bench.window, missionId);

    bench.notes.events = beforeEvents;
    await bench.probe.sample("generated", { gc: true, resetWindow: true });

    const openedAt = performance.now();

    await profiled(name, "open", bench, async () => {
      await navigate(bench.window, `/missions/${missionId}`);

      await expect(bench.window.getByText(endMarker(last))).toBeVisible({
        timeout: 600_000,
      });

      await settle(bench.window);
    });

    bench.notes.openMs = Math.round(performance.now() - openedAt);
    const opened = await bench.probe.sample("opened", { resetWindow: true });

    await bench.probe.sample("opened-gc", { gc: true });

    await profiled(name, "live", bench, async () => {
      await sendMessage(bench, missionId, "BENCH live");
      await waitIdle(bench.window, turns + 1);

      await expect(bench.window.getByText(endMarker("live"))).toBeVisible({ timeout: 120_000 });

      await settle(bench.window);
    });

    const live = await bench.probe.sample("live", { resetWindow: true });
    const liveEvents = (await threadEvents(bench.window, missionId)) - beforeEvents;

    bench.notes.liveEvents = liveEvents;
    bench.notes.liveScriptMsPerEvent =
      Math.round(((live.cpu.scriptMs - opened.cpu.scriptMs) / liveEvents) * 100) / 100;

    bench.notes.liveTaskMsPerEvent =
      Math.round(((live.cpu.taskMs - opened.cpu.taskMs) / liveEvents) * 100) / 100;

    await bench.probe.sample("live-gc", { gc: true });
    await dumpEvents(name, bench, missionId);
    await heapSnapshots(name, bench);
    await released(bench, [missionId]);
    await record(name, bench, { scenario: "long-transcript", n: target, turns });
  });
}

const historyTurns = Number(process.env.CHEF_BENCH_HISTORY_TURNS ?? 1);

for (const target of (process.env.CHEF_BENCH_HISTORY ?? "500,2000,5000,10000")
  .split(",")
  .map(Number))
  if (selected("long-transcript"))
    benchTest(`long-transcript events=${target} turns=${historyTurns}`, 1_800_000, () =>
      longTranscript(target, historyTurns),
    );

const terminalLines = Number(process.env.CHEF_BENCH_TERMINAL_LINES ?? 20_000);

async function terminalTail(bench: Bench, sessionId: string): Promise<string> {
  const first = await request(bench.window, { type: "attach-terminal", sessionId, after: 0 });

  if (first.type !== "terminal-replay") throw new Error(`Expected a replay: ${first.type}`);
  const after = Math.max(0, first.replay.watermark - 16);
  const tail = await request(bench.window, { type: "attach-terminal", sessionId, after });

  if (tail.type !== "terminal-replay") throw new Error(`Expected a replay: ${tail.type}`);

  return tail.replay.events.map((event) => (event.type === "data" ? event.data : "")).join("");
}

async function terminals(n: number) {
  const name = `terminals-${n}`;

  await withBench(async (bench) => {
    const repositoryPath = createRepository(bench.desktop.directory, "bench-repo");
    const project = await createProject(bench.window, [{ type: "local", path: repositoryPath }]);
    const repository = project.repositories[0]!;

    serveBenchTurns(bench.server, () => ({
      ...streaming,
      steps: 1,
      deltasPerStep: 1,
      delayMs: 0,
      gate: false,
    }));

    await bench.probe.sample("baseline", { gc: true });
    const missionIds: string[] = [];

    for (let index = 0; index < n; index++)
      missionIds.push(
        await startMission(bench, project.id, `BENCH t${index}`, {
          id: repository.id,
          name: repository.name,
        }),
      );

    await waitIdle(bench.window, n);
    const command = `seq -f 'chef bench terminal line %g ${"-".repeat(70)}' 1 ${terminalLines}; printf 'CHEF_%s\\n' DONE`;
    const startedAt = performance.now();

    const sessions: string[] = [];

    for (const missionId of missionIds) {
      await navigate(bench.window, `/missions/${missionId}`);
      const panel = bench.window.locator("[role=tabpanel]:visible");

      await panel.getByRole("button", { name: "Add pane", exact: true }).click();
      await bench.window.getByRole("button", { name: "Add Terminal tab", exact: true }).click();

      await expect(panel.getByRole("textbox", { name: "Terminal input", exact: true })).toBeEnabled(
        { timeout: 60_000 },
      );

      const session = (await snapshot(bench.window)).sessions.find(
        (item) => item.kind === "terminal" && item.missionId === missionId,
      );

      if (!session) throw new Error("Expected the opened terminal Session");
      sessions.push(session.id);
      await request(bench.window, {
        type: "terminal-input",
        sessionId: session.id,
        data: `${command}\r`,
      });
    }

    for (const sessionId of sessions)
      await expect
        .poll(() => terminalTail(bench, sessionId), {
          timeout: 600_000,
          message: `Terminal ${sessionId} must print its end marker`,
        })
        .toContain("CHEF_DONE");

    bench.notes.outputMs = Math.round(performance.now() - startedAt);
    await bench.probe.sample("peak", { resetWindow: true });
    await bench.probe.sample("peak-gc", { gc: true });

    const replayAt = performance.now();

    await showTab(bench, 1);

    await expect(
      bench.window.locator("[role=tabpanel]:visible .xterm-accessibility-tree"),
    ).toContainText("CHEF_DONE", { timeout: 300_000 });

    bench.notes.replayMs = Math.round(performance.now() - replayAt);
    await bench.probe.sample("replayed", { resetWindow: true });
    await heapSnapshots(name, bench);

    for (const sessionId of sessions)
      await request(bench.window, { type: "terminate-terminal", sessionId });

    await expect
      .poll(
        async () =>
          (await snapshot(bench.window)).sessions.filter(
            (session) => session.kind === "terminal" && session.status === "running",
          ).length,
        { timeout: 120_000 },
      )
      .toBe(0);

    await released(bench, missionIds);
    await record(name, bench, { scenario: "terminals", n });
  });
}

for (const n of sizes([1, 5, 10, 25, 50]))
  if (selected("terminals")) benchTest(`terminals N=${n}`, 1_800_000, () => terminals(n));

async function soak(n: number, rounds: number) {
  const name = `soak-${n}x${rounds}`;

  await withBench(async (bench) => {
    const project = await createProject(bench.window);

    serveBenchTurns(bench.server, () => ({
      ...streaming,
      steps: 2,
      deltasPerStep: 20,
      gate: false,
    }));

    await bench.probe.sample("baseline", { gc: true });
    const missionIds: string[] = [];

    for (let index = 0; index < n; index++)
      missionIds.push(await startMission(bench, project.id, `BENCH s${index}r0`));

    for (const [index, missionId] of missionIds.entries()) {
      await navigate(bench.window, `/missions/${missionId}`);

      await expect(pageTabs(bench.window)).toHaveCount(index + 2);
    }

    await waitIdle(bench.window, n);
    await bench.probe.sample("round-0", { gc: true, resetWindow: true });

    for (let round = 1; round < rounds; round++) {
      await Promise.all(
        missionIds.map((missionId, index) =>
          sendMessage(bench, missionId, `BENCH s${index}r${round}`),
        ),
      );

      let idle = false;
      const waiting = waitIdle(bench.window, n * (round + 1)).then(() => {
        idle = true;
      });

      for (let index = 0; !idle; index++) await showTab(bench, 1 + (index % n));
      await waiting;
      await bench.probe.sample(`round-${round}`, { gc: true, resetWindow: true });
    }

    bench.notes.eventsPerThread = await threadEvents(bench.window, missionIds[0]!);
    await heapSnapshots(name, bench);
    await released(bench, missionIds);
    await record(name, bench, { scenario: "soak", n, rounds });
  });
}

if (selected("soak")) {
  const n = Number(process.env.CHEF_BENCH_SOAK_THREADS ?? 10);
  const rounds = Number(process.env.CHEF_BENCH_SOAK_ROUNDS ?? 20);

  benchTest(`soak N=${n} rounds=${rounds}`, 3_600_000, () => soak(n, rounds));
}
