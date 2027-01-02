/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { replacementFor } from "../src/engines/adapter/migrate";
import { runNodeFixture } from "./node-fixture";

test("Earlier API keys and models move to the agents that replace them", async () => {
  expect(await runNodeFixture("earlier-sign-ins")).toEqual({ signIns: "moved" });
}, 70_000);

const available = [
  { id: "claude/default", name: "Default: Sonnet 4.5" },
  { id: "claude/opus", name: "Opus 4.1" },
  { id: "claude/haiku", name: "Haiku 4.5" },
  { id: "codex/gpt-5.1-codex-max", name: "GPT-5.1 Codex Max" },
  { id: "codex/gpt-5.1-codex", name: "GPT-5.1 Codex" },
  { id: "opencode/openrouter/qwen/qwen3-coder", name: "Qwen3 Coder" },
  { id: "antigravity/gemini-3-pro", name: "Gemini 3 Pro" },
];

test("An earlier model becomes the closest model of the same vendor", () => {
  for (const [earlier, replacement] of [
    ["anthropic/claude-opus-4-1-20250805", "claude/opus"],
    ["claude-bridge/claude-sonnet-4-5", "claude/default"],
    ["anthropic/claude-haiku-4-5", "claude/haiku"],
    ["openai-codex/gpt-5.1-codex", "codex/gpt-5.1-codex"],
    ["openrouter/qwen/qwen3-coder", "opencode/openrouter/qwen/qwen3-coder"],
    ["antigravity-bridge/gemini-3-pro", "antigravity/gemini-3-pro"],
  ] as const)
    expect(replacementFor(earlier, available)).toBe(replacement);
});

test("An earlier model without a close replacement goes back to the default", () => {
  for (const earlier of [
    "anthropic/claude-fable-1",
    "openai/gpt-4o",
    "openrouter/qwen/qwen3-max",
    "together/llama",
    "no-provider",
  ])
    expect(replacementFor(earlier, available)).toBeNull();
});
