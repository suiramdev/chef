import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { Schema } from "effect";
import type { CDPSession, ElectronApplication, Page } from "playwright";

import { ownedTree } from "../process-tree";
import type { NodeInspector } from "./inspector";

type ReactRenderer = { version?: string };

export type ChannelStats = { count: number; bytes: number; max: number };

export type Sample = {
  label: string;
  at: number;
  processes: Record<string, { count: number; rssKb: number; workingSetKb: number }>;
  mainHeapMb: number;
  renderer: {
    heapUsedMb: number;
    heapTotalMb: number;
    nodes: number;
    documents: number;
    listeners: number;
    elements: number;
    activePanelElements: number;
    openTabs: number;
  };
  cpu: {
    taskMs: number;
    scriptMs: number;
    layoutMs: number;
    styleMs: number;
    mainMs: number;
    daemonMs: number;
  };
  responsiveness: {
    longTasks: number;
    longTaskMs: number;
    maxTaskMs: number;
    frames: number;
    maxFrameGapMs: number;
  };
  reactCommits: number;
  daemon: { rssKb: number; heapUsedMb: number; heapTotalMb: number; externalMb: number };
  socket: { maxBufferedKb: number; terminated: number };
  children: { count: number; rssKb: number; commands: string[] };
  ipc: Record<string, ChannelStats>;
  snapshotKeys: Record<string, number>;
  databaseMb: number;
};

const Metric = Schema.Struct({ name: Schema.String, value: Schema.Number });
const Metrics = Schema.Struct({ metrics: Schema.Array(Metric) });
const HeapUsage = Schema.Struct({ usedSize: Schema.Number, totalSize: Schema.Number });

const DomCounters = Schema.Struct({
  documents: Schema.Number,
  nodes: Schema.Number,
  jsEventListeners: Schema.Number,
});

const MemoryUsage = Schema.fromJsonString(
  Schema.Struct({
    rss: Schema.Number,
    heapUsed: Schema.Number,
    heapTotal: Schema.Number,
    external: Schema.Number,
  }),
);

const Socket = Schema.fromJsonString(
  Schema.Struct({ max: Schema.Number, terminated: Schema.Number }),
);

const Profiled = Schema.Struct({ profile: Schema.Unknown });

const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

function safeRss(pids: readonly number[]): Map<number, { rssKb: number; command: string }> {
  const rows = new Map<number, { rssKb: number; command: string }>();

  if (pids.length === 0) return rows;
  const wanted = new Set(pids);
  const table = execFileSync("ps", ["-axo", "pid=,rss=,comm="], { encoding: "utf8" });

  for (const line of table.trim().split("\n")) {
    const [pid, rss, ...command] = line.trim().split(/\s+/);

    if (pid && rss && wanted.has(Number(pid)))
      rows.set(Number(pid), { rssKb: Number(rss), command: path.basename(command.join(" ")) });
  }

  return rows;
}

async function directorySize(directory: string, match: RegExp): Promise<number> {
  const entries = await readdir(directory).catch(() => []);
  let total = 0;

  for (const entry of entries)
    if (match.test(entry)) total += (await stat(path.join(directory, entry))).size;

  return total;
}

export async function installReactCommitCounter(application: ElectronApplication, window: Page) {
  await application.context().addInitScript(() => {
    const counter = { commits: 0 };

    Object.assign(globalThis, {
      __chefBenchReact: counter,
      __REACT_DEVTOOLS_GLOBAL_HOOK__: {
        renderers: new Map(),
        supportsFiber: true,
        isDisabled: false,
        inject(renderer: ReactRenderer) {
          this.renderers.set(this.renderers.size + 1, renderer);

          return this.renderers.size;
        },
        onCommitFiberRoot() {
          counter.commits++;
        },
        onCommitFiberUnmount() {},
        onPostCommitFiberRoot() {},
        onScheduleFiberRoot() {},
        setStrictMode() {},
        checkDCE() {},
      },
    });
  });

  await window.reload();
}

export class Probe {
  private readonly samples: Sample[] = [];

  private constructor(
    private readonly application: ElectronApplication,
    private readonly window: Page,
    private readonly cdp: CDPSession,
    private readonly daemon: NodeInspector,
    private readonly dataDirectory: string,
    readonly daemonPid: number,
  ) {}

  static async attach(
    application: ElectronApplication,
    window: Page,
    daemon: NodeInspector,
    dataDirectory: string,
  ): Promise<Probe> {
    const cdp = await window.context().newCDPSession(window);

    await cdp.send("Performance.enable");
    const daemonPid = Number(await readFile(path.join(dataDirectory, "daemon.lock"), "utf8"));

    await application.evaluate(({ BrowserWindow }) => {
      const stats: Record<string, { count: number; bytes: number; max: number }> = {};
      const changed: Record<string, number> = {};
      let previous: Record<string, string> = {};

      Object.assign(globalThis, { __chefBenchIpc: stats, __chefBenchSnapshotKeys: changed });

      for (const browserWindow of BrowserWindow.getAllWindows()) {
        const contents = browserWindow.webContents;
        const send = contents.send.bind(contents);

        contents.send = (channel, ...args) => {
          const size = JSON.stringify(args[0] ?? null).length;
          const entry = (stats[channel] ??= { count: 0, bytes: 0, max: 0 });

          entry.count++;
          entry.bytes += size;
          entry.max = Math.max(entry.max, size);

          if (channel === "chef:snapshot-changed" && args[0] instanceof Object) {
            const next: Record<string, string> = {};

            for (const [key, value] of Object.entries(args[0])) {
              if (key === "revision") continue;
              next[key] = JSON.stringify(value);

              if (previous[key] !== next[key]) changed[key] = (changed[key] ?? 0) + 1;
            }

            previous = next;
          }

          send(channel, ...args);
        };
      }
    });

    const script = execFileSync("ps", ["-o", "command=", "-p", String(daemonPid)], {
      encoding: "utf8",
    })
      .trim()
      .split(" ")
      .at(-1)!;

    const line = (await readFile(script, "utf8"))
      .split("\n")
      .findIndex((text) => text.includes("client.bufferedAmount > 8 * 1024 * 1024"));

    if (line >= 0) {
      await daemon.send("Debugger.enable");
      await daemon.send("Debugger.setBreakpointByUrl", {
        lineNumber: line,
        urlRegex: "dist/index\\.js$",
        condition:
          "(globalThis.__chefBenchSocket ??= { max: 0, terminated: 0 }, globalThis.__chefBenchSocket.max = Math.max(globalThis.__chefBenchSocket.max, client.bufferedAmount), client.bufferedAmount > 8 * 1024 * 1024 && globalThis.__chefBenchSocket.terminated++, false)",
      });
    }

    const probe = new Probe(application, window, cdp, daemon, dataDirectory, daemonPid);

    await probe.installRendererCounters();

    return probe;
  }

  async installRendererCounters(): Promise<void> {
    await this.window.evaluate(() => {
      const stats = { longTasks: 0, longTaskMs: 0, maxTaskMs: 0, frames: 0, maxFrameGapMs: 0 };

      Object.assign(globalThis, { __chefBenchFrames: stats });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          stats.longTasks++;
          stats.longTaskMs += entry.duration;
          stats.maxTaskMs = Math.max(stats.maxTaskMs, entry.duration);
        }
      }).observe({ type: "longtask", buffered: false });

      let last = performance.now();
      const frame = (now: number) => {
        stats.frames++;
        stats.maxFrameGapMs = Math.max(stats.maxFrameGapMs, now - last);
        last = now;
        requestAnimationFrame(frame);
      };

      requestAnimationFrame(frame);
    });
  }

  async gc(): Promise<void> {
    for (let pass = 0; pass < 3; pass++) {
      await this.cdp.send("HeapProfiler.collectGarbage");
      await this.daemon.send("HeapProfiler.collectGarbage");
    }
  }

  async sample(label: string, options: { gc?: boolean; resetWindow?: boolean } = {}) {
    if (options.gc) await this.gc();
    const metrics = await this.application.evaluate(({ app }) =>
      app.getAppMetrics().map((metric) => ({
        pid: metric.pid,
        type: metric.type,
        workingSetKb: metric.memory.workingSetSize,
      })),
    );

    const main = await this.application.evaluate(() => {
      const usage = process.cpuUsage();

      return { heap: process.memoryUsage().heapUsed, cpu: (usage.user + usage.system) / 1000 };
    });

    const daemonCpu = await this.daemon.evaluate(
      "(() => { const usage = process.cpuUsage(); return (usage.user + usage.system) / 1000; })()",
      Schema.Number,
    );

    // SAFETY: the main-process send wrapper installed in attach() owns __chefBenchIpc and only stores ChannelStats entries.
    const ipc = await this.application.evaluate(
      () =>
        structuredClone(
          Object(globalThis).__chefBenchIpc as Record<
            string,
            { count: number; bytes: number; max: number }
          >,
        ) ?? {},
    );

    // SAFETY: the main-process send wrapper installed in attach() owns __chefBenchSnapshotKeys and only stores per-key change counts.
    const snapshotKeys = await this.application.evaluate(() =>
      structuredClone(
        (Object(globalThis).__chefBenchSnapshotKeys as Record<string, number> | undefined) ?? {},
      ),
    );

    const heap = Schema.decodeUnknownSync(HeapUsage)(await this.cdp.send("Runtime.getHeapUsage"));
    const dom = Schema.decodeUnknownSync(DomCounters)(await this.cdp.send("Memory.getDOMCounters"));
    const performanceMetrics = new Map(
      Schema.decodeUnknownSync(Metrics)(await this.cdp.send("Performance.getMetrics")).metrics.map(
        (metric) => [metric.name, metric.value],
      ),
    );

    const page = await this.window.evaluate((reset) => {
      // SAFETY: installRendererCounters() owns __chefBenchFrames and always stores these five numeric counters.
      const frames = Object(globalThis).__chefBenchFrames as {
        longTasks: number;
        longTaskMs: number;
        maxTaskMs: number;
        frames: number;
        maxFrameGapMs: number;
      };

      const snapshot = { ...frames };

      if (reset) {
        frames.maxTaskMs = 0;
        frames.maxFrameGapMs = 0;
      }

      const panels = Array.from(
        document.querySelectorAll<HTMLElement>("[role=tabpanel][id^=page-panel-]"),
      );

      const active = panels.find((panel) => panel.offsetParent !== null || panel.checkVisibility());

      return {
        frames: snapshot,
        elements: document.getElementsByTagName("*").length,
        activePanelElements: active ? active.getElementsByTagName("*").length : 0,
        openTabs: panels.length,
        reactCommits: Number(Object(globalThis).__chefBenchReact?.commits ?? -1),
      };
    }, options.resetWindow ?? false);

    const socket = await this.daemon.evaluate(
      "JSON.stringify(globalThis.__chefBenchSocket ?? { max: 0, terminated: 0 })",
      Socket,
    );

    const daemonMemory = await this.daemon.evaluate(
      "JSON.stringify(process.memoryUsage())",
      MemoryUsage,
    );

    const tree = ownedTree([this.daemonPid]);

    tree.delete(this.daemonPid);
    const children = safeRss([...tree.keys()]);
    const electron = safeRss(metrics.map((metric) => metric.pid));
    const processes: Sample["processes"] = {};

    for (const metric of metrics) {
      const entry = (processes[metric.type] ??= { count: 0, rssKb: 0, workingSetKb: 0 });

      entry.count++;
      entry.rssKb += electron.get(metric.pid)?.rssKb ?? 0;
      entry.workingSetKb += metric.workingSetKb;
    }

    const sample: Sample = {
      label,
      at: Date.now(),
      processes,
      mainHeapMb: mb(main.heap),
      renderer: {
        heapUsedMb: mb(heap.usedSize),
        heapTotalMb: mb(heap.totalSize),
        nodes: dom.nodes,
        documents: dom.documents,
        listeners: dom.jsEventListeners,
        elements: page.elements,
        activePanelElements: page.activePanelElements,
        openTabs: page.openTabs,
      },
      cpu: {
        taskMs: Math.round((performanceMetrics.get("TaskDuration") ?? 0) * 1000),
        scriptMs: Math.round((performanceMetrics.get("ScriptDuration") ?? 0) * 1000),
        layoutMs: Math.round((performanceMetrics.get("LayoutDuration") ?? 0) * 1000),
        styleMs: Math.round((performanceMetrics.get("RecalcStyleDuration") ?? 0) * 1000),
        mainMs: Math.round(main.cpu),
        daemonMs: Math.round(daemonCpu),
      },
      responsiveness: {
        longTasks: page.frames.longTasks,
        longTaskMs: Math.round(page.frames.longTaskMs),
        maxTaskMs: Math.round(page.frames.maxTaskMs),
        frames: page.frames.frames,
        maxFrameGapMs: Math.round(page.frames.maxFrameGapMs),
      },
      reactCommits: page.reactCommits,
      daemon: {
        rssKb: safeRss([this.daemonPid]).get(this.daemonPid)?.rssKb ?? 0,
        heapUsedMb: mb(daemonMemory.heapUsed),
        heapTotalMb: mb(daemonMemory.heapTotal),
        externalMb: mb(daemonMemory.external),
      },
      socket: { maxBufferedKb: Math.round(socket.max / 1024), terminated: socket.terminated },
      children: {
        count: children.size,
        rssKb: [...children.values()].reduce((total, child) => total + child.rssKb, 0),
        commands: [...children.values()].map((child) => child.command),
      },
      ipc,
      snapshotKeys,
      databaseMb: mb(await directorySize(this.dataDirectory, /\.(db|sqlite)(-wal|-shm)?$/)),
    };

    this.samples.push(sample);

    return sample;
  }

  all(): readonly Sample[] {
    return this.samples;
  }

  async startProfile(): Promise<void> {
    await this.cdp.send("Profiler.enable");
    await this.cdp.send("Profiler.setSamplingInterval", { interval: 200 });
    await this.cdp.send("Profiler.start");
  }

  async stopProfile(destination: string): Promise<void> {
    const { profile } = await this.cdp.send("Profiler.stop");

    await writeFile(destination, JSON.stringify(profile));
    await this.cdp.send("Profiler.disable");
  }

  async startDaemonProfile(): Promise<void> {
    await this.daemon.send("Profiler.enable");
    await this.daemon.send("Profiler.start");
  }

  async stopDaemonProfile(destination: string): Promise<void> {
    const { result } = await this.daemon.send("Profiler.stop");

    await writeFile(
      destination,
      JSON.stringify(Schema.decodeUnknownSync(Profiled)(result).profile),
    );

    await this.daemon.send("Profiler.disable");
  }

  async rendererHeapSnapshot(destination: string): Promise<void> {
    const file = createWriteStream(destination);
    const write = (payload: { chunk: string }) => file.write(payload.chunk);

    this.cdp.on("HeapProfiler.addHeapSnapshotChunk", write);

    await this.cdp
      .send("HeapProfiler.takeHeapSnapshot", { reportProgress: false })
      .finally(async () => {
        this.cdp.off("HeapProfiler.addHeapSnapshotChunk", write);
        const finished = once(file, "finish");

        file.end();
        await finished;
      });
  }

  daemonHeapSnapshot(destination: string): Promise<void> {
    return this.daemon.heapSnapshot(destination);
  }

  async daemonDescendants(): Promise<number[]> {
    const tree = ownedTree([this.daemonPid]);

    tree.delete(this.daemonPid);

    return [...tree.keys()];
  }

  async detach(): Promise<void> {
    await this.cdp.detach().catch(() => undefined);
  }
}
