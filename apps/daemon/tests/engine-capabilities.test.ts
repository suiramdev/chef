/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { EffortLevel } from "@chef/domain";
import { SnapshotAgentAccount } from "@chef/protocol";
import { Schema } from "effect";

import { snapshotAgentAccount } from "../src/agents/accounts";
import { adapterDriver } from "../src/engines/adapter/driver";
import { EngineOptionUnsupported, unsupportedEngineOption } from "../src/engines/options";

const withoutEffort = {
  displayName: "Fake Engine",
  capabilities: {
    ...adapterDriver.capabilities,
    options: { ...adapterDriver.capabilities.options, effort: false },
  },
};

describe("engine capabilities", () => {
  test("an account reaches clients as a valid snapshot account carrying Chef's capabilities", () => {
    const projected = snapshotAgentAccount({
      id: "6f1c5d8e-6d0b-4c1a-9a51-6d1f4c2b9e10",
      harnessId: "chef",
      name: "Chef",
    });

    expect(Schema.is(SnapshotAgentAccount)(projected)).toBe(true);
    expect(projected.capabilities).toEqual(adapterDriver.capabilities);
  });

  const rows: ReadonlyArray<{
    readonly name: string;
    readonly driver: Pick<typeof adapterDriver, "displayName" | "capabilities">;
    readonly effort: EffortLevel | null;
    readonly refused: boolean;
  }> = [
    { name: "Chef takes an effort level", driver: adapterDriver, effort: "high", refused: false },
    { name: "Chef takes the default effort", driver: adapterDriver, effort: null, refused: false },
    {
      name: "an engine without effort refuses an effort level",
      driver: withoutEffort,
      effort: "low",
      refused: true,
    },
    {
      name: "an engine without effort takes the default effort",
      driver: withoutEffort,
      effort: null,
      refused: false,
    },
  ];

  for (const row of rows)
    test(row.name, () => {
      const refusal = unsupportedEngineOption(row.driver, { effort: row.effort });

      expect(refusal === null).toBe(!row.refused);
    });

  test("a refused effort is a typed error naming the engine and the option", () => {
    const refusal = unsupportedEngineOption(withoutEffort, { effort: "high" });

    expect(refusal).toBeInstanceOf(EngineOptionUnsupported);
    expect(refusal?.option).toBe("effort");
    expect(refusal?.message).toBe(
      "Fake Engine doesn't support effort levels. Use the default effort.",
    );
  });
});
