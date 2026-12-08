import type { Api, Model, SimpleStreamOptions } from "@earendil-works/pi-ai";
import { getModels } from "@earendil-works/pi-ai/compat";
import type { ProviderModelConfig } from "@earendil-works/pi-coding-agent";

const standardContext = 200_000;

const efforts = ["low", "medium", "high", "xhigh", "max"] as const;

type Effort = (typeof efforts)[number];

const isEffort = (value: unknown): value is Effort => efforts.some((effort) => effort === value);

export function bridgeModels(): ProviderModelConfig[] {
  return getModels("anthropic")
    .filter((model) => !/-20\d{6}$/.test(model.id))
    .map((model) => ({
      id: model.id,
      name: model.name.replace(/ \(latest\)$/, ""),
      reasoning: model.reasoning,
      thinkingLevelMap: model.thinkingLevelMap,
      input: model.input,
      contextWindow: Math.min(model.contextWindow, standardContext),
      maxTokens: model.maxTokens,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    }));
}

export function claudeEffort(
  model: Model<Api>,
  reasoning: SimpleStreamOptions["reasoning"],
): Effort | undefined {
  if (reasoning === undefined) return undefined;

  const mapped = model.thinkingLevelMap?.[reasoning];

  if (mapped === null) return undefined;

  const level = mapped ?? reasoning;

  return level === "minimal" ? "low" : isEffort(level) ? level : undefined;
}
