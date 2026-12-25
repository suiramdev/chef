import {
  clampThinkingLevel,
  type Api,
  type Model,
  type ModelThinkingLevel,
} from "@earendil-works/pi-ai";
import type { ProviderModelConfig } from "@earendil-works/pi-coding-agent";

const levels = ["low", "medium", "high", "xhigh"] as const;

interface Family {
  readonly id: string;
  readonly name: string;
  readonly context: number;
  readonly output: number;
  readonly highest: "high" | "xhigh";
}

const families: ReadonlyArray<Family> = [
  {
    id: "gemini-4-neon",
    name: "Gemini 4 Neon",
    context: 524_288,
    output: 262_144,
    highest: "xhigh",
  },
  {
    id: "gemini-4-hydrogen",
    name: "Gemini 4 Hydrogen",
    context: 1_048_576,
    output: 262_144,
    highest: "xhigh",
  },
  {
    id: "gemini-4-carbon",
    name: "Gemini 4 Carbon",
    context: 1_048_576,
    output: 262_144,
    highest: "high",
  },
  {
    id: "claude-sonnet-5-5",
    name: "Claude Sonnet 5.5",
    context: 1_000_000,
    output: 128_000,
    highest: "high",
  },
  {
    id: "claude-opus-5-5",
    name: "Claude Opus 5.5",
    context: 1_000_000,
    output: 128_000,
    highest: "high",
  },
];

export const isClaude = (id: string): boolean => id.startsWith("claude-");

export const pickerModels = (): ProviderModelConfig[] =>
  families.map(({ id, name, context, output, highest }) => ({
    id,
    name,
    reasoning: true,
    thinkingLevelMap: {
      off: null,
      minimal: null,
      low: "low",
      medium: "medium",
      high: "high",
      xhigh: highest === "xhigh" ? "xhigh" : null,
      max: null,
    },
    input: ["text", "image"],
    contextWindow: context,
    maxTokens: output,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  }));

type Level = (typeof levels)[number];

export function thinkingLevel(model: Model<Api>, requested: ModelThinkingLevel | undefined): Level {
  const clamped = clampThinkingLevel(model, requested ?? "medium");

  return levels.find((level) => level === clamped) ?? "medium";
}

const nativeXhigh = 100;

export const thinkingConfig = (id: string, level: Level) => ({
  includeThoughts: true,
  thinkingBudget: isClaude(id) ? 0 : undefined,
  thinkingLevel: level === "xhigh" ? nativeXhigh : level.toUpperCase(),
});
