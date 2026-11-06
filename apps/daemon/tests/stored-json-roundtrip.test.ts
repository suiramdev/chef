/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  AgentAccountSettings,
  ApprovalRule,
  ThreadEvent,
  RephraseSettings,
  RunUsage,
  TerminalEvent,
  MissionLayout,
} from "@chef/domain";
import { Result, Schema } from "effect";

const corpus = fileURLToPath(new URL("./fixtures/stored-json-corpus.json", import.meta.url));
const golden = fileURLToPath(new URL("./golden/stored-json-roundtrip.json", import.meta.url));

const persistedSchemas: Record<string, Schema.Codec<unknown, unknown>> = {
  AgentAccountSettings,
  ApprovalRule,
  ThreadEvent,
  RephraseSettings,
  RunUsage,
  TerminalEvent,
  MissionLayout,
};

type Entry = { name: string; schema: string; stored: string; invalid?: true };

type RoundTrip =
  | { name: string; decodes: true; decoded: unknown; encoded: string }
  | { name: string; decodes: false };

function roundTrip({ name, schema, stored }: Entry): RoundTrip {
  const json = Schema.fromJsonString(persistedSchemas[schema]!);
  const decoded = Schema.decodeUnknownResult(json)(stored);

  if (Result.isFailure(decoded)) return { name, decodes: false };

  return {
    name,
    decodes: true,
    decoded: JSON.parse(JSON.stringify(decoded.success)),
    encoded: Schema.encodeSync(json)(decoded.success),
  };
}

test("stored JSON decodes and re-encodes exactly as the golden records (UPDATE_GOLDEN=1 regenerates)", async () => {
  const entries: ReadonlyArray<Entry> = JSON.parse(await readFile(corpus, "utf8"));
  const results = entries.map(roundTrip);

  if (process.env.UPDATE_GOLDEN === "1")
    await writeFile(golden, `${JSON.stringify(results, null, 2)}\n`);

  const expected: ReadonlyArray<RoundTrip> = JSON.parse(await readFile(golden, "utf8"));

  expect(results.map(({ name, decodes }) => ({ name, decodes }))).toEqual(
    entries.map(({ name, invalid }) => ({ name, decodes: !invalid })),
  );

  const serialised = (result: RoundTrip) => JSON.stringify(result);

  expect(results.map(serialised)).toEqual(expected.map(serialised));
});
