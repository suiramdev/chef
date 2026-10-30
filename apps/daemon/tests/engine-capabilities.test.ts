/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { EngineCapabilities, type AgentAccount } from "@chef/domain";
import { SnapshotAgentAccount } from "@chef/protocol";
import { Schema } from "effect";

import { snapshotAgentAccount } from "../src/agent-accounts";
import { ompDriver, opencodeAcpDriver } from "../src/engines/acp/AcpDriver";
import { claudeCodeDriver } from "../src/engines/claude/ClaudeCodeDriver";
import { claudeModels } from "../src/engines/claude/ClaudeProbe";
import { codexDriver } from "../src/engines/codex/CodexDriver";
import {
  EngineOptionUnsupported,
  effectiveApprovalMode,
  unsupportedEngineOption,
  type RequestedEngineOptions,
} from "../src/engines/EngineOptions";
import { openCodeDriver } from "../src/engines/opencode/OpenCodeDriver";
import { piDriver } from "../src/engines/pi/PiDriver";

const account = (harnessId: AgentAccount["harnessId"]): AgentAccount => ({
  id: "6f1c5d8e-6d0b-4c1a-9a51-6d1f4c2b9e10",
  harnessId,
  name: "Personal",
  enabled: true,
  configDirectory: null,
});

const everything: RequestedEngineOptions = {
  effort: "high",
  fastMode: true,
  planMode: true,
  approvalMode: "ask",
};

describe("engine capabilities", () => {
  test("the snapshot carries the Claude driver's capabilities", () => {
    const projected = snapshotAgentAccount(account("claude"));

    expect(projected.capabilities).toEqual(claudeCodeDriver.capabilities);
    expect(Schema.is(SnapshotAgentAccount)(projected)).toBe(true);
    expect(Schema.is(EngineCapabilities)(projected.capabilities)).toBe(true);
  });

  test("the snapshot carries the Codex driver's capabilities", () => {
    const projected = snapshotAgentAccount(account("codex"));

    expect(projected.capabilities).toEqual(codexDriver.capabilities);
    expect(Schema.is(SnapshotAgentAccount)(projected)).toBe(true);
  });

  test("an account without a driver keeps no capabilities", () => {
    expect(snapshotAgentAccount(account("amp"))).toEqual(account("amp"));
  });

  test("Claude models announce their own effort levels and fast mode", () => {
    const { models } = claudeModels([
      {
        value: "opus",
        displayName: "Opus",
        description: "Most capable",
        supportsEffort: true,
        supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
        supportsFastMode: true,
      },
      { value: "haiku", displayName: "Haiku", description: "Fastest" },
    ]);

    expect(
      models.map(({ id, effortLevels, fastMode }) => ({ id, effortLevels, fastMode })),
    ).toEqual([
      { id: "opus", effortLevels: ["low", "medium", "high", "xhigh", "max"], fastMode: true },
      { id: "haiku", effortLevels: [], fastMode: false },
    ]);
  });

  test("only Claude Code can rewind its session", () => {
    expect(
      [claudeCodeDriver, codexDriver, piDriver, openCodeDriver, ompDriver, opencodeAcpDriver].map(
        (driver) => [driver.kind, driver.capabilities.session.rewind] as const,
      ),
    ).toEqual([
      ["claude-code", true],
      ["codex", false],
      ["pi", false],
      ["opencode", false],
      ["omp", false],
      ["opencode-acp", false],
    ]);
  });

  test("Claude accepts every option Chef can send today", () => {
    expect(unsupportedEngineOption(claudeCodeDriver, everything)).toBeNull();
  });

  test("an option the engine lacks is rejected with a typed error", () => {
    const bare = {
      displayName: "Fake Engine",
      capabilities: {
        ...claudeCodeDriver.capabilities,
        approvals: { ...claudeCodeDriver.capabilities.approvals, enforcement: "none" as const },
        options: { ...claudeCodeDriver.capabilities.options, effort: false, fastMode: false },
      },
    };

    const reject = (options: Partial<RequestedEngineOptions>) =>
      unsupportedEngineOption(bare, {
        effort: null,
        fastMode: false,
        planMode: false,
        approvalMode: "auto",
        ...options,
      });

    expect(reject({})).toBeNull();
    expect(reject({ effort: "high" })).toBeInstanceOf(EngineOptionUnsupported);
    expect(reject({ effort: "high" })?.option).toBe("effort");
    expect(reject({ fastMode: true })?.option).toBe("fastMode");
    expect(reject({ approvalMode: "ask" })?.option).toBe("approvalMode");
    expect(reject({ approvalMode: "ask" })?.message).toStartWith("Fake Engine ");
    expect(
      unsupportedEngineOption(
        {
          ...bare,
          capabilities: {
            ...bare.capabilities,
            approvals: { ...bare.capabilities.approvals, planMode: false },
          },
        },
        { effort: null, fastMode: false, planMode: true, approvalMode: "auto" },
      )?.option,
    ).toBe("planMode");
  });

  test("a missing approval mode means auto without approvals and ask with them", () => {
    expect(effectiveApprovalMode(piDriver, undefined)).toBe("auto");
    expect(effectiveApprovalMode(claudeCodeDriver, undefined)).toBe("ask");
    expect(effectiveApprovalMode(piDriver, "ask")).toBe("ask");
    expect(effectiveApprovalMode(claudeCodeDriver, "auto")).toBe("auto");
  });
});
