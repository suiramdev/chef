import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const oxlint = path.join(root, "node_modules/.bin/oxlint");

const lint = (source, baseline = {}) => {
  const directory = mkdtempSync(path.join(tmpdir(), "chef-safety-"));

  try {
    writeFileSync(path.join(directory, "sample.ts"), source);
    writeFileSync(
      path.join(directory, "oxlint.json"),
      JSON.stringify({
        jsPlugins: [
          { name: "chef-safety", specifier: path.join(import.meta.dirname, "safety-comments.mjs") },
        ],
        rules: { "chef-safety/safety-needs-unsafe-code": ["error", { baseline }] },
        categories: { correctness: "off" },
      }),
    );

    const run = spawnSync(oxlint, ["-c", "oxlint.json", "-f", "unix", "sample.ts"], {
      cwd: directory,
      encoding: "utf8",
      env: { ...process.env, SAFETY_COMMENTS_BASELINE: "" },
    });

    return run.stdout
      .split("\n")
      .filter((line) => line.includes("safety-needs-unsafe-code"))
      .map((line) => Number(line.split(":")[1]));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

test("accepts SAFETY on the cast it justifies (b6ef68d, threads.e2e.ts)", () => {
  expect(
    lint(`declare const node: HTMLElement;
node.addEventListener("transitionrun", (event) => {
  // SAFETY: the DOM dispatches transitionrun as a TransitionEvent.
  node.dataset.fade += \` \${(event as TransitionEvent).propertyName}\`;
});
`),
  ).toEqual([]);
});

test("rejects SAFETY narrating a loop with nothing unsafe (7f05e29, thread-projection.ts)", () => {
  expect(
    lint(`declare const unclaimed: Array<{ startedAt: string }>;
declare function earlierRound(ask: { startedAt: string }): { rounds: Array<{ startedAt: string }> } | undefined;

// SAFETY: an ask no tool call claims (its asker is a delegated mission, say) reads as a round of the conversation it continues, as any other ask does.
for (const ask of unclaimed) {
  const conversation = earlierRound(ask);

  if (!conversation) continue;
  conversation.rounds.push(ask);
}
`),
  ).toEqual([4]);
});

test("accepts non-null assertions, any, trailing comments and directives", () => {
  expect(
    lint(`declare const names: Array<string>;
// SAFETY: names is never empty here.
export const last = names.at(-1)!;
export const loose = JSON.parse("1") as number; // SAFETY: the literal is a number.
// SAFETY: the test fixture is deliberately ill-typed.
// @ts-expect-error
export const wrong: string = 1;
`),
  ).toEqual([]);
});

test("does not count as const or code more than five lines below", () => {
  expect(
    lint(`// SAFETY: frozen tuple.
export const pair = [1, 2] as const;

// SAFETY: too far from the cast.
export function far(value: unknown) {
  const first = 1;
  const second = 2;
  const third = 3;
  const fourth = first + second + third;

  return (value as number) + fourth;
}
`),
  ).toEqual([1, 4]);
});

test("the baseline allows existing hits and asks to be lowered once they go", () => {
  const source = `// SAFETY: narration.
export const one = 1;
`;

  expect(lint(source, { "sample.ts": 1 })).toEqual([]);
  expect(lint(source, { "sample.ts": 2 })).toHaveLength(1);
});
