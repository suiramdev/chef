import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { Notes } from "./harness";
import type { Sample } from "./probe";

type Run = {
  name: string;
  scenario: string;
  n: number;
  rounds?: number;
  notes: Notes;
  samples: Sample[];
};

const mb = (kb: number) => Math.round(kb / 102.4) / 10;

const at = (run: Run, label: string) => run.samples.find((sample) => sample.label === label);

const rss = (sample: Sample | undefined, type: string) =>
  sample ? mb(sample.processes[type]?.rssKb ?? 0) : 0;

function exponent(points: ReadonlyArray<readonly [number, number]>): string {
  const usable = points.filter(([n, value]) => n > 0 && value > 0);

  if (usable.length < 2) return "n/a";
  const xs = usable.map(([n]) => Math.log(n));
  const ys = usable.map(([, value]) => Math.log(value));
  const meanX = xs.reduce((total, value) => total + value, 0) / xs.length;
  const meanY = ys.reduce((total, value) => total + value, 0) / ys.length;
  let numerator = 0;
  let denominator = 0;

  for (let index = 0; index < xs.length; index++) {
    numerator += (xs[index]! - meanX) * (ys[index]! - meanY);
    denominator += (xs[index]! - meanX) ** 2;
  }

  const slope = numerator / denominator;
  const shape = slope < 0.25 ? "constant" : slope < 1.2 ? "linear" : "superlinear";

  return `${shape} (k≈${slope.toFixed(2)})`;
}

function growth(runs: readonly Run[], value: (run: Run) => number, baseline: (run: Run) => number) {
  return exponent(runs.map((run) => [run.n, value(run) - baseline(run)] as const));
}

function chart(title: string, runs: readonly Run[], series: Record<string, (run: Run) => number>) {
  const lines = [
    "```mermaid",
    "xychart-beta",
    `  title "${title}"`,
    `  x-axis "N" [${runs.map((run) => run.n).join(", ")}]`,
    `  y-axis "MB"`,
  ];

  for (const value of Object.values(series))
    lines.push(`  line [${runs.map((run) => value(run)).join(", ")}]`);

  lines.push("```", "", `Lines in order: ${Object.keys(series).join(", ")}.`, "");

  return lines.join("\n");
}

function concurrentTable(runs: readonly Run[]): string {
  const rows = runs.map((run) => {
    const base = at(run, "baseline");
    const opened = at(run, "opened");
    const peak = at(run, "peak");
    const peakGc = at(run, "peak-gc");
    const released = at(run, "released");
    const ipc = released?.ipc ?? {};
    const { switches } = run.notes;

    return [
      run.n,
      `${rss(peak, "Tab")} / ${rss(released, "Tab")} (${rss(base, "Tab")})`,
      `${peak?.renderer.heapUsedMb} / ${peakGc?.renderer.heapUsedMb} / ${released?.renderer.heapUsedMb} (${base?.renderer.heapUsedMb})`,
      `${peakGc?.renderer.nodes} / ${released?.renderer.nodes}`,
      `${at(run, "completed")?.renderer.heapUsedMb} MB · ${at(run, "completed")?.renderer.nodes} nodes`,
      `${rss(peak, "Browser")} / ${rss(released, "Browser")}`,
      `${rss(peak, "GPU")}`,
      `${mb(peak?.daemon.rssKb ?? 0)} / ${mb(released?.daemon.rssKb ?? 0)} (${mb(base?.daemon.rssKb ?? 0)})`,
      `${peak?.daemon.heapUsedMb} / ${peakGc?.daemon.heapUsedMb} / ${released?.daemon.heapUsedMb} (${base?.daemon.heapUsedMb})`,
      `${Math.round(((peak?.cpu.daemonMs ?? 0) - (opened?.cpu.daemonMs ?? 0)) / 100) / 10} s · ${Math.round(((peak?.cpu.mainMs ?? 0) - (opened?.cpu.mainMs ?? 0)) / 100) / 10} s`,
      `${peak?.children.count} · ${mb(peak?.children.rssKb ?? 0)}`,
      `${Math.round(((peak?.cpu.scriptMs ?? 0) - (opened?.cpu.scriptMs ?? 0)) / 100) / 10} s`,
      `${peak?.responsiveness.longTasks ?? 0} · ${peak?.responsiveness.maxTaskMs ?? 0} ms`,
      `${ipc["chef:thread-event"]?.count ?? 0} · ${mb((ipc["chef:thread-event"]?.bytes ?? 0) / 1024)}`,
      `${ipc["chef:snapshot-changed"]?.count ?? 0} · ${mb((ipc["chef:snapshot-changed"]?.bytes ?? 0) / 1024)} · ${Math.round((ipc["chef:snapshot-changed"]?.max ?? 0) / 1024)} KB`,
      `${run.notes.streamedMs} ms`,
      switches && switches.p50 > 0 ? `${switches.p50} / ${switches.p95} / ${switches.max}` : "—",
    ].join(" | ");
  });

  return [
    "| N | Renderer RSS MB peak / released (baseline) | Renderer JS heap MB peak / peak after GC / released (baseline) | DOM nodes peak / released | All tabs rendered, idle (GC) | Main RSS MB peak / released | GPU RSS MB | Daemon RSS MB peak / released (baseline) | Daemon heap MB peak / peak after GC / released (baseline) | Daemon · main CPU while streaming | Child processes at peak · RSS MB | Renderer script time while streaming | Long tasks · max | thread-event msgs · MB | snapshot-changed msgs · MB · max | Stream wall time | Tab switch ms p50 / p95 / max |",
    "| ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((row) => `| ${row} |`),
  ].join("\n");
}

function longTable(runs: readonly Run[]): string {
  return [
    "| Events | Generate | Open time | Renderer JS heap MB opened / after GC | DOM nodes | Renderer RSS MB | Long tasks while opening · max | Live events | Renderer script ms per live event | Task ms per live event | Heap after live (GC) | Daemon RSS MB | Released renderer heap MB |",
    "| ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...runs.map((run) => {
      const opened = at(run, "opened");
      const openedGc = at(run, "opened-gc");
      const generated = at(run, "generated");
      const liveGc = at(run, "live-gc");
      const released = at(run, "released");

      return `| ${run.notes.events} | ${run.notes.generateMs} ms | ${run.notes.openMs} ms | ${opened?.renderer.heapUsedMb} / ${openedGc?.renderer.heapUsedMb} | ${openedGc?.renderer.nodes} | ${rss(opened, "Tab")} | ${(opened?.responsiveness.longTasks ?? 0) - (generated?.responsiveness.longTasks ?? 0)} · ${opened?.responsiveness.maxTaskMs} ms | ${run.notes.liveEvents} | ${run.notes.liveScriptMsPerEvent} | ${run.notes.liveTaskMsPerEvent} | ${liveGc?.renderer.heapUsedMb} | ${mb(liveGc?.daemon.rssKb ?? 0)} | ${released?.renderer.heapUsedMb} |`;
    }),
  ].join("\n");
}

function terminalTable(runs: readonly Run[]): string {
  return [
    "| N | Output wall time | Renderer JS heap MB peak / after GC / released | Renderer RSS MB peak / replayed / released | Daemon RSS MB peak / after GC / released | Daemon heap MB peak / after GC | PTY processes · RSS MB | SQLite MB | terminal-event msgs · MB | Replay one terminal on tab show | Max task while streaming |",
    "| ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...runs.map((run) => {
      const peak = at(run, "peak");
      const peakGc = at(run, "peak-gc");
      const replayed = at(run, "replayed");
      const released = at(run, "released");
      const ipc = released?.ipc["chef:terminal-event"];

      return `| ${run.n} | ${run.notes.outputMs} ms | ${peak?.renderer.heapUsedMb} / ${peakGc?.renderer.heapUsedMb} / ${released?.renderer.heapUsedMb} | ${rss(peak, "Tab")} / ${rss(replayed, "Tab")} / ${rss(released, "Tab")} | ${mb(peak?.daemon.rssKb ?? 0)} / ${mb(peakGc?.daemon.rssKb ?? 0)} / ${mb(released?.daemon.rssKb ?? 0)} | ${peak?.daemon.heapUsedMb} / ${peakGc?.daemon.heapUsedMb} | ${peak?.children.count} · ${mb(peak?.children.rssKb ?? 0)} | ${released?.databaseMb} | ${ipc?.count ?? 0} · ${mb((ipc?.bytes ?? 0) / 1024)} | ${run.notes.replayMs} ms | ${peak?.responsiveness.maxTaskMs} ms |`;
    }),
  ].join("\n");
}

function soakTable(run: Run): string {
  const rounds = run.samples.filter((sample) => sample.label.startsWith("round-"));
  const first = rounds[1] ?? rounds[0];
  const last = rounds.at(-1);
  const slope = (value: (sample: Sample) => number) =>
    first && last && rounds.length > 2
      ? ((value(last) - value(first)) / (rounds.length - 2)).toFixed(2)
      : "n/a";

  return [
    `Soak: ${run.n} threads, ${run.rounds} rounds, ${run.notes.eventsPerThread} events per thread at the end, all tabs open.`,
    "",
    "| Round | Renderer JS heap MB (GC) | DOM nodes | Renderer RSS MB | Daemon heap MB (GC) | Daemon RSS MB | Main RSS MB | SQLite MB | Long tasks (cumulative) |",
    "| ---: | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rounds.map(
      (sample) =>
        `| ${sample.label.slice(6)} | ${sample.renderer.heapUsedMb} | ${sample.renderer.nodes} | ${rss(sample, "Tab")} | ${sample.daemon.heapUsedMb} | ${mb(sample.daemon.rssKb)} | ${rss(sample, "Browser")} | ${sample.databaseMb} | ${sample.responsiveness.longTasks} |`,
    ),
    "",
    `Slope per round after round 1: renderer heap ${slope((sample) => sample.renderer.heapUsedMb)} MB, DOM ${slope((sample) => sample.renderer.nodes)} nodes, renderer RSS ${slope((sample) => rss(sample, "Tab"))} MB, daemon heap ${slope((sample) => sample.daemon.heapUsedMb)} MB, daemon RSS ${slope((sample) => mb(sample.daemon.rssKb))} MB.`,
    "",
    "```mermaid",
    "xychart-beta",
    `  title "Soak: ${run.n} threads, memory per round (after GC)"`,
    `  x-axis "Round" [${rounds.map((sample) => sample.label.slice(6)).join(", ")}]`,
    `  y-axis "MB"`,
    `  line [${rounds.map((sample) => sample.renderer.heapUsedMb).join(", ")}]`,
    `  line [${rounds.map((sample) => rss(sample, "Tab")).join(", ")}]`,
    `  line [${rounds.map((sample) => sample.daemon.heapUsedMb).join(", ")}]`,
    `  line [${rounds.map((sample) => mb(sample.daemon.rssKb)).join(", ")}]`,
    "```",
    "",
    "Lines in order: renderer JS heap, renderer RSS, daemon JS heap, daemon RSS.",
  ].join("\n");
}

export async function report(directory: string): Promise<string> {
  const runs: Run[] = [];

  for (const file of await readdir(directory))
    if (file.endsWith(".json"))
      runs.push(JSON.parse(await readFile(path.join(directory, file), "utf8")));

  const of = (scenario: string) =>
    runs.filter((run) => run.scenario === scenario).sort((left, right) => left.n - right.n);

  const sections: string[] = [];

  for (const scenario of ["concurrent-one-tab", "concurrent-tabs"]) {
    const list = of(scenario);

    if (list.length === 0) continue;
    sections.push(
      `### ${scenario}`,
      "",
      concurrentTable(list),
      "",
      `Scaling of the increase over baseline: renderer heap at peak after GC ${growth(
        list,
        (run) => at(run, "peak-gc")?.renderer.heapUsedMb ?? 0,
        (run) => at(run, "baseline")?.renderer.heapUsedMb ?? 0,
      )}, renderer RSS at peak ${growth(
        list,
        (run) => rss(at(run, "peak"), "Tab"),
        (run) => rss(at(run, "baseline"), "Tab"),
      )}, daemon RSS at peak ${growth(
        list,
        (run) => mb(at(run, "peak")?.daemon.rssKb ?? 0),
        (run) => mb(at(run, "baseline")?.daemon.rssKb ?? 0),
      )}, renderer script time ${growth(
        list,
        (run) => (at(run, "peak")?.cpu.scriptMs ?? 0) - (at(run, "opened")?.cpu.scriptMs ?? 0),
        () => 0,
      )}, snapshot-changed bytes ${growth(
        list,
        (run) => at(run, "released")?.ipc["chef:snapshot-changed"]?.bytes ?? 0,
        () => 0,
      )}.`,
      "",
      chart(`${scenario}: memory at peak against N`, list, {
        "renderer RSS": (run) => rss(at(run, "peak"), "Tab"),
        "renderer JS heap (GC)": (run) => at(run, "peak-gc")?.renderer.heapUsedMb ?? 0,
        "daemon RSS": (run) => mb(at(run, "peak")?.daemon.rssKb ?? 0),
        "main RSS": (run) => rss(at(run, "peak"), "Browser"),
      }),
    );
  }

  const long = of("long-transcript");

  if (long.length) sections.push("### long-transcript", "", longTable(long), "");
  const terminals = of("terminals");

  if (terminals.length) sections.push("### terminals", "", terminalTable(terminals), "");

  for (const run of of("soak")) sections.push("### soak", "", soakTable(run), "");

  return sections.join("\n");
}

if (import.meta.main)
  process.stdout.write(
    await report(process.argv[2] ?? path.join(process.cwd(), ".e2e", "memory-bench")),
  );
