import { readFile } from "node:fs/promises";
import path from "node:path";

import { Schema } from "effect";

const Profile = Schema.Struct({
  nodes: Schema.Array(
    Schema.Struct({
      id: Schema.Number,
      callFrame: Schema.Struct({
        functionName: Schema.String,
        url: Schema.String,
        lineNumber: Schema.Number,
      }),
      children: Schema.optional(Schema.Array(Schema.Number)),
    }),
  ),
  samples: Schema.Array(Schema.Number),
  timeDeltas: Schema.Array(Schema.Number),
});

type Profile = typeof Profile.Type;

const decodeProfile = Schema.decodeUnknownSync(Schema.fromJsonString(Profile));

const focus = [
  "projectThread",
  "foldWorkIntoOneActivityPerRun",
  "projectMissionUsage",
  "flush",
  "decodeUnknownSync",
  "performWorkOnRoot",
  "commitRoot",
  "ResponseMarkdown",
  "Markdown",
  "runSync",
  "ThreadTranscript",
  "MissionThread",
  "Navigation",
];

export function summarize(profile: Profile, top = 20): string {
  const parent = new Map<number, number>();
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));

  for (const node of profile.nodes)
    for (const child of node.children ?? []) parent.set(child, node.id);

  const label = (id: number) => {
    const frame = byId.get(id)!.callFrame;
    const file = frame.url ? path.basename(frame.url).replace(/-[A-Za-z0-9_-]{8}\.js$/, ".js") : "";

    return `${frame.functionName || "(anonymous)"}${file ? ` ${file}:${frame.lineNumber + 1}` : ""}`;
  };

  const self = new Map<string, number>();
  const inclusive = new Map<string, number>();
  let total = 0;

  for (let index = 0; index < profile.samples.length; index++) {
    const delta = (profile.timeDeltas[index + 1] ?? profile.timeDeltas[index] ?? 0) / 1000;
    const leaf = profile.samples[index]!;
    const seen = new Set<string>();

    total += delta;
    self.set(label(leaf), (self.get(label(leaf)) ?? 0) + delta);

    for (let node: number | undefined = leaf; node !== undefined; node = parent.get(node)) {
      const name = byId.get(node)!.callFrame.functionName;

      if (focus.includes(name) && !seen.has(name)) {
        seen.add(name);
        inclusive.set(name, (inclusive.get(name) ?? 0) + delta);
      }
    }
  }

  const idle = (self.get("(idle)") ?? 0) + (self.get("(program)") ?? 0);

  return [
    `Profiled ${Math.round(total)} ms, ${Math.round(total - idle)} ms busy.`,
    "",
    "| Function (inclusive) | ms | Share of busy time |",
    "| --- | ---: | ---: |",
    ...[...inclusive]
      .sort((left, right) => right[1] - left[1])
      .map(
        ([name, ms]) =>
          `| \`${name}\` | ${Math.round(ms)} | ${Math.round((ms / Math.max(1, total - idle)) * 100)}% |`,
      ),
    "",
    "| Function (self) | ms |",
    "| --- | ---: |",
    ...[...self]
      .sort((left, right) => right[1] - left[1])
      .slice(0, top)
      .map(([name, ms]) => `| \`${name.replaceAll("|", "/")}\` | ${Math.round(ms)} |`),
  ].join("\n");
}

if (import.meta.main)
  for (const file of process.argv.slice(2)) {
    process.stdout.write(`## ${path.basename(file)}\n\n`);
    process.stdout.write(`${summarize(decodeProfile(await readFile(file, "utf8")))}\n\n`);
  }
