import { execFileSync } from "node:child_process";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply, Snapshot } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { ElectronApplication, Page } from "playwright";

import { withDesktop, type DesktopFixture } from "../desktop-fixture";
import { chefAccount, startModelFixtureServer, fixtureModel } from "../model-fixture";
import type { ModelServer } from "../model-server";
import { freePort, inspectedNode, NodeInspector } from "./inspector";
import { installReactCommitCounter, Probe, type Sample } from "./probe";

export type Notes = {
  survivingChildren?: number[];
  eventsPerThread?: number;
  streamedMs?: number;
  switches?: { count: number; p50: number; p95: number; max: number };
  idleSwitches?: { p50: number; max: number };
  generateMs?: number;
  events?: number;
  openMs?: number;
  liveEvents?: number;
  liveScriptMsPerEvent?: number;
  liveTaskMsPerEvent?: number;
  outputMs?: number;
  replayMs?: number;
};

export type RunInfo = {
  scenario?: string;
  n?: number;
  threads?: number;
  turns?: number;
  rounds?: number;
  failure?: string;
};

export type Bench = {
  desktop: DesktopFixture;
  application: ElectronApplication;
  window: Page;
  server: ModelServer;
  probe: Probe;
  accountId: string;
  notes: Notes;
};

export const outputDirectory =
  process.env.CHEF_BENCH_OUT ?? path.join(process.cwd(), ".e2e", "memory-bench");

export const heapSnapshotsAt = new Set(
  (process.env.CHEF_BENCH_HEAP ?? "").split(",").filter((entry) => entry !== ""),
);

export function progress(message: string): void {
  process.stdout.write(`[bench ${new Date().toISOString().slice(11, 19)}] ${message}\n`);
}

export function sizes(fallback: readonly number[]): number[] {
  const configured = process.env.CHEF_BENCH_SIZES;

  return configured ? configured.split(",").map(Number) : [...fallback];
}

export function selected(scenario: string): boolean {
  const configured = process.env.CHEF_BENCH_SCENARIOS;

  return !configured || configured.split(",").includes(scenario);
}

export async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

export async function snapshot(window: Page): Promise<Snapshot> {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error(`Expected a snapshot: ${reply.type}`);

  return reply.snapshot;
}

export async function navigate(window: Page, hash: string): Promise<void> {
  await window.evaluate((target) => {
    location.hash = target;
  }, hash);
}

export function pageTabs(window: Page) {
  return window.getByRole("tablist", { name: "Open pages", exact: true }).getByRole("tab");
}

export async function settle(window: Page): Promise<void> {
  await window.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

export async function startMission(
  bench: Bench,
  projectId: string,
  prompt: string,
  repository?: { id: string; name: string },
): Promise<string> {
  const text = repository ? `@${repository.name} ${prompt}` : prompt;
  const reply = await request(bench.window, {
    type: "start-mission",
    projectId,
    agentAccountId: bench.accountId,
    mode: "checkout",
    prompt: text,
    context: {
      mentions: repository
        ? [
            {
              start: 0,
              end: repository.name.length + 1,
              target: { type: "repository", repositoryId: repository.id },
            },
          ]
        : [],
      attachmentIds: [],
    },
    model: null,
    effort: null,
    approvalMode: "auto",
  });

  if (reply.type !== "mission-started") throw new Error(`Expected a Mission: ${reply.type}`);

  return reply.missionId;
}

export async function sendMessage(bench: Bench, missionId: string, prompt: string) {
  const reply = await request(bench.window, {
    type: "send-message",
    missionId,
    prompt,
    model: null,
    effort: null,
    approvalMode: "auto",
    context: { mentions: [], attachmentIds: [] },
  });

  if (reply.type !== "thread-ack") throw new Error(`Expected an acknowledgement: ${reply.type}`);
}

export async function installRunTracker(window: Page): Promise<void> {
  await window.evaluate(() => {
    const runs: Record<string, string> = {};

    Object.assign(globalThis, { __chefBenchRuns: runs });
    globalThis.window.chef.onThreadEvent(({ event }) => {
      if (event.type === "run-status") runs[event.runId] = event.status;
    });
  });
}

export async function waitIdle(window: Page, runs: number, timeout = 600_000): Promise<void> {
  await expect
    .poll(
      () =>
        window.evaluate((expected) => {
          // SAFETY: installRunTracker() owns __chefBenchRuns and only stores run-status strings keyed by run id.
          const statuses = Object.values(
            Object(globalThis).__chefBenchRuns as Record<string, string>,
          );

          return (
            statuses.length >= expected &&
            statuses.every((status) =>
              ["completed", "failed", "cancelled", "interrupted"].includes(status),
            )
          );
        }, runs),
      { timeout, intervals: [250, 500, 1000], message: `${runs} bench runs must finish` },
    )
    .toBe(true);
}

export async function threadEvents(window: Page, missionId: string): Promise<number> {
  const reply = await request(window, { type: "thread", missionId, after: 0 });

  if (reply.type !== "thread-state") throw new Error(`Expected thread state: ${reply.type}`);

  return reply.watermark;
}

export async function archiveAll(bench: Bench, missionIds: readonly string[]): Promise<void> {
  await navigate(bench.window, "/");

  await expect(bench.window.getByRole("tab", { selected: true })).toBeVisible();

  for (const missionId of missionIds)
    await request(bench.window, { type: "set-mission-archived", missionId, archived: true });

  await expect.poll(() => pageTabs(bench.window).count(), { timeout: 60_000 }).toBe(1);
}

export function createRepository(directory: string, name: string): string {
  const repository = path.join(directory, name);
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

  execFileSync("mkdir", ["-p", repository]);
  execFileSync("sh", ["-c", `printf '# bench\\n' > '${path.join(repository, "README.md")}'`]);
  git("init", "--initial-branch=main");
  git("add", ".");
  git(
    "-c",
    "user.name=Chef bench",
    "-c",
    "user.email=bench@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-m",
    "Bench fixture",
  );

  return repository;
}

export async function createProject(
  window: Page,
  sources: Array<{ type: "local"; path: string }> = [],
) {
  const created = await request(window, { type: "create-project", name: "Bench", sources });

  if (created.type !== "project-created") throw new Error(`Expected a Project: ${created.type}`);
  const project = created.snapshot.projects.find((item) => item.id === created.projectId);

  if (!project) throw new Error("Expected the bench Project in the snapshot");

  return project;
}

export async function record(name: string, bench: Bench, extra: RunInfo = {}): Promise<void> {
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(
    path.join(outputDirectory, `${name}.json`),
    JSON.stringify(
      {
        name,
        recordedAt: new Date().toISOString(),
        notes: bench.notes,
        ...extra,
        samples: bench.probe.all(),
      },
      null,
      2,
    ),
  );
}

export async function heapSnapshots(name: string, bench: Bench): Promise<void> {
  if (!heapSnapshotsAt.has(name)) return;
  await mkdir(outputDirectory, { recursive: true });
  await bench.probe.gc();
  await bench.probe.rendererHeapSnapshot(
    path.join(outputDirectory, `${name}.renderer.heapsnapshot`),
  );

  await bench.probe.daemonHeapSnapshot(path.join(outputDirectory, `${name}.daemon.heapsnapshot`));
}

export const profilesAt = new Set(
  (process.env.CHEF_BENCH_PROFILE ?? "").split(",").filter((entry) => entry !== ""),
);

export async function profiled<T>(
  name: string,
  phase: string,
  bench: Bench,
  work: () => Promise<T>,
  process: "renderer" | "daemon" = "renderer",
): Promise<T> {
  if (!profilesAt.has(name)) return work();
  const destination = path.join(outputDirectory, `${name}.${phase}.cpuprofile`);

  await mkdir(outputDirectory, { recursive: true });
  await (process === "daemon" ? bench.probe.startDaemonProfile() : bench.probe.startProfile());

  return work().finally(() =>
    process === "daemon"
      ? bench.probe.stopDaemonProfile(destination)
      : bench.probe.stopProfile(destination),
  );
}

export async function dumpEvents(name: string, bench: Bench, missionId: string): Promise<void> {
  if (!profilesAt.has(name)) return;
  const events: unknown[] = [];
  let cursor = 0;

  for (;;) {
    const reply = await request(bench.window, { type: "thread", missionId, after: cursor });

    if (reply.type !== "thread-state") throw new Error(`Expected thread state: ${reply.type}`);
    if (reply.events.length === 0) break;
    events.push(...reply.events);
    cursor = reply.events.at(-1)!.sequence;
  }

  await writeFile(path.join(outputDirectory, `${name}.events.json`), JSON.stringify(events));
}

export function sampler(bench: Bench, label: string, everyMs = 2000) {
  let running: Promise<Sample | void> = Promise.resolve();
  const timer = setInterval(() => {
    running = running.then(() => bench.probe.sample(label).catch(() => undefined));
  }, everyMs);

  return async () => {
    clearInterval(timer);
    await running;
  };
}

export function withBench(run: (bench: Bench) => Promise<void>): Promise<void> {
  return startModelFixtureServer().then((server) =>
    withDesktop(async (desktop) => {
      await server.installAgent(desktop.dataDirectory, [fixtureModel]);
      const port = await freePort();
      const node = await inspectedNode(desktop.directory, port);
      const window = await desktop.launch({ CHEF_NODE_EXECUTABLE: node, SHELL: "/bin/sh" });
      const application = desktop.application();

      progress("launched");
      await window.emulateMedia({ reducedMotion: "reduce" });
      await installReactCommitCounter(application, window);

      await expect(window.locator("#main-content")).toHaveAttribute("aria-busy", "false");

      progress("react hook installed");
      const account = await chefAccount(window);
      const inspector = await NodeInspector.connect(port);
      const probe = await Probe.attach(application, window, inspector, desktop.dataDirectory);

      await installRunTracker(window);
      progress("probe attached");

      const bench: Bench = {
        desktop,
        application,
        window,
        server,
        probe,
        accountId: account.id,
        notes: {},
      };

      try {
        await run(bench);
      } catch (failure) {
        await probe.sample("failure").catch(() => undefined);
        await record(`failed-${test.info().title.replace(/\W+/g, "-")}`, bench, {
          failure: String(failure),
        });

        throw failure;
      } finally {
        await probe.detach();
        inspector.close();
        await mkdir(outputDirectory, { recursive: true });
        await copyFile(
          path.join(desktop.directory, "daemon.log"),
          path.join(outputDirectory, `daemon-${test.info().title.replace(/\W+/g, "-")}.log`),
        ).catch(() => undefined);
      }
    }).finally(() => server.close()),
  );
}

export function benchTest(name: string, timeout: number, body: () => Promise<void>) {
  test(name, async () => {
    test.setTimeout(timeout);
    await body();
  });
}
