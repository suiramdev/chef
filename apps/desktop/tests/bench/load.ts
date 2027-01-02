import { lastUserText, type ModelChunk, type ModelServer, type ModelReply } from "../model-server";

export type StreamShape = {
  steps: number;
  deltasPerStep: number;
  deltaChars: number;
  delayMs: number;
  alternateReasoning: boolean;
  toolOutputLines: number;
  gate: boolean;
};

const prose = [
  "The projection walks every committed event again, so a long transcript repays its whole history on each flush.",
  "Here the daemon writes one SQLite row per event, then broadcasts it to every connected client.",
  "A hidden tab keeps its DOM and its committed events alive until the user closes it.",
  "Terminal history is persisted without a cap, so replaying a busy shell reads every chunk again.",
];

const blocks = [
  (index: number) =>
    `\n\n### Step ${index}\n\n${prose[index % prose.length]} ${prose[(index + 1) % prose.length]}\n`,
  (index: number) =>
    `\n\n- item ${index} keeps **bold** and \`code\`\n- second item with a [link](https://example.invalid/${index})\n- third item: ${prose[index % prose.length]}\n`,
  (index: number) =>
    `\n\n\`\`\`ts\nexport function step${index}(events: readonly number[]): number {\n  return events.reduce((total, event) => total + event * ${index}, 0);\n}\n\`\`\`\n`,
  (index: number) =>
    `\n\n| Column | Value ${index} |\n| --- | --- |\n| events | ${index * 7} |\n| bytes | ${index * 131} |\n`,
];

function text(index: number, chars: number): string {
  let value = "";

  for (let part = index; value.length < chars; part++) value += blocks[part % blocks.length]!(part);

  return value;
}

export const tagOf = (prompt: string) => /\bBENCH ([A-Za-z0-9-]+)/.exec(prompt)?.[1];

export const startGate = (tag: string) => `${tag}:start`;

export const doneGate = (tag: string) => `${tag}:done`;

export const endMarker = (tag: string) => `BENCH-END-${tag}`;

function body(shape: StreamShape, step: number): ModelChunk[] {
  const chunks: ModelChunk[] = [];

  for (let delta = 0; delta < shape.deltasPerStep; delta++) {
    const index = step * shape.deltasPerStep + delta;

    if (shape.alternateReasoning) chunks.push({ reasoning: `Checking part ${index}. ` });
    chunks.push(text(index, shape.deltaChars));

    if (shape.delayMs > 0) chunks.push({ delayMs: shape.delayMs });
  }

  return chunks;
}

export function turn(shape: StreamShape, tag: string, step: number): ModelReply {
  const gate: ModelChunk[] = step === 0 && shape.gate ? [{ hold: startGate(tag) }] : [];

  if (step < shape.steps - 1)
    return {
      chunks: [...gate, { reasoning: `Planning step ${step}.` }, ...body(shape, step)],
      toolCall: {
        name: "bash",
        arguments: {
          command: `seq -f 'bench ${tag} line %g of the tool output' 1 ${shape.toolOutputLines}`,
        },
      },
    };

  return {
    chunks: [
      ...gate,
      ...body(shape, step),
      ...(shape.gate ? [{ hold: doneGate(tag) }] : []),
      `\n\n${endMarker(tag)}\n`,
    ],
  };
}

export function serveBenchTurns(
  server: ModelServer,
  shape: (tag: string) => StreamShape,
): { turns: Map<string, number> } {
  const turns = new Map<string, number>();

  server.script(
    (request) => request.kind === "conversation" && tagOf(lastUserText(request)) !== undefined,
    (request, step) => {
      const tag = tagOf(lastUserText(request))!;

      if (step === 0) turns.set(tag, (turns.get(tag) ?? 0) + 1);

      return turn(shape(tag), tag, step);
    },
  );

  return { turns };
}
