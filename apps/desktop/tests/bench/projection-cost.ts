import { readFile } from "node:fs/promises";

import { ThreadEvent } from "@chef/domain";
import { Schema } from "effect";

import { projectThread } from "../../src/renderer/pages/mission/model/thread-projection";

const historyPage = 128;

function timed(work: () => void, runs = 5): number {
  const times: number[] = [];

  for (let run = 0; run < runs; run++) {
    const started = performance.now();

    work();
    times.push(performance.now() - started);
  }

  return times.sort((left, right) => left - right)[Math.floor(runs / 2)]!;
}

export function cost(events: readonly ThreadEvent[]): string {
  const lines = [
    "| Events | One projectThread | Projection work to open (one flush per 128-event page) | Schema decode of every event |",
    "| ---: | ---: | ---: | ---: |",
  ];

  for (const size of [500, 1000, 2000, 5000, 10_000, events.length]) {
    if (size > events.length) continue;
    const prefix = events.slice(0, size);
    const once = timed(() => projectThread(prefix));
    const open = timed(() => {
      const committed: ThreadEvent[] = [];

      for (let offset = 0; offset < prefix.length; offset += historyPage) {
        committed.push(...prefix.slice(offset, offset + historyPage));
        projectThread([...committed]);
      }
    }, 1);

    const encoded = prefix.map((event) => Schema.encodeSync(ThreadEvent)(event));
    const decode = timed(() => {
      for (const event of encoded) Schema.decodeUnknownSync(ThreadEvent)(event);
    }, 3);

    lines.push(
      `| ${size} | ${once.toFixed(1)} ms | ${Math.round(open)} ms | ${Math.round(decode)} ms |`,
    );
  }

  return lines.join("\n");
}

if (import.meta.main) {
  const events = Schema.decodeUnknownSync(Schema.Array(ThreadEvent))(
    JSON.parse(await readFile(process.argv[2]!, "utf8")),
  );

  process.stdout.write(`${cost(events)}\n`);
}
