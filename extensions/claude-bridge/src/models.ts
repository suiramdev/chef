import type { Api, Model } from "@earendil-works/pi-ai";
import { getModels } from "@earendil-works/pi-ai/compat";
import type { ProviderModelConfig } from "@earendil-works/pi-coding-agent";

const standardContext = 200_000;

const anthropicModels = (): ReadonlyArray<Model<Api>> =>
  getModels("anthropic").filter((model) => !/-20\d{6}$/.test(model.id));

export function bridgeModels(): ProviderModelConfig[] {
  return anthropicModels().map((model) => ({
    id: model.id,
    name: model.name.replace(/ \(latest\)$/, ""),
    reasoning: model.reasoning,
    thinkingLevelMap: model.thinkingLevelMap,
    input: model.input,
    contextWindow: Math.min(model.contextWindow, standardContext),
    maxTokens: model.maxTokens,
    cost: model.cost,
  }));
}

export function anthropicModel(model: Model<Api>): Model<Api> {
  const catalog = anthropicModels().find((candidate) => candidate.id === model.id);

  return {
    ...catalog,
    ...model,
    api: "anthropic-messages",
    baseUrl: "https://api.anthropic.com",
    compat: {
      ...catalog?.compat,
      ...model.compat,
      supportsMidConvoSystemMessages: false,
      supportsMidConvoToolChanges: false,
      supportsMidConvoEffort: false,
    },
  };
}
