import type {
  AgentAccountModels,
  AgentAccountSettings,
  EffortLevel,
  ModelPreference,
} from "@chef/domain";

import { engineSupports, type EngineAccount } from "./engine-capabilities";

export interface VisibleModel {
  id: string;
  name: string;
  description: string;
  custom: boolean;
  favorite: boolean;
  enabled: boolean;
  reasoning: boolean;
  effortLevels: ReadonlyArray<EffortLevel>;
}

// SAFETY: Auto is a selection state beside the real effort levels; a classifier model picks the level at run time, so it carries its own label rather than an EffortLevel entry.
export const autoEffortLabel = "Auto";

export const effortLabels: Record<EffortLevel, string> = {
  off: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};

export function visibleModels(
  catalog: AgentAccountModels | undefined,
  preferences: ReadonlyArray<ModelPreference>,
): VisibleModel[] {
  const available = catalog?.status === "available";
  const catalogById = new Map((catalog?.models ?? []).map((model) => [model.id, model]));
  const saved = new Set(preferences.map((preference) => preference.id));
  const entries: VisibleModel[] = [];

  for (const preference of preferences) {
    const model = catalogById.get(preference.id);

    if (!preference.custom && available && !model) continue;
    entries.push({
      id: preference.id,
      name: preference.custom ? (preference.name ?? preference.id) : (model?.name ?? preference.id),
      description: model?.description ?? "",
      custom: preference.custom,
      favorite: preference.favorite,
      enabled: preference.enabled,
      reasoning: model?.reasoning ?? false,
      effortLevels: model?.effortLevels ?? [],
    });
  }

  for (const model of catalog?.models ?? []) {
    if (saved.has(model.id)) continue;
    entries.push({ ...model, custom: false, favorite: false, enabled: true });
  }

  return entries;
}

export interface ModelTraits {
  effort: EffortLevel | null;
  auto: boolean;
}

export const defaultTraits: ModelTraits = { effort: null, auto: false };

export function supportedTraits(
  model: VisibleModel | undefined,
  traits: ModelTraits,
  autoAvailable = false,
): ModelTraits {
  const auto = traits.auto && autoAvailable && (model?.effortLevels.length ?? 0) > 0;

  return {
    auto,
    effort:
      !auto && traits.effort !== null && model?.effortLevels.includes(traits.effort)
        ? traits.effort
        : null,
  };
}

export function withEngineOptions(
  account: EngineAccount | undefined,
  model: VisibleModel,
): VisibleModel {
  return {
    ...model,
    effortLevels: engineSupports(account, "options.effort") ? model.effortLevels : [],
  };
}

export interface ProviderDefault {
  id: string | null;
  model: VisibleModel | undefined;
  effort: EffortLevel | null;
  // SAFETY: the account default may be Auto; the stored level stays beside it as the fallback when the classifier cannot decide.
  effortAuto: boolean;
  configured: boolean;
}

export function providerDefault(
  catalog: AgentAccountModels | undefined,
  settings: AgentAccountSettings | undefined,
  models: ReadonlyArray<VisibleModel>,
): ProviderDefault {
  const configured = (settings?.defaultModel ?? null) !== null;
  const id = settings?.defaultModel ?? catalog?.defaultModel ?? null;

  return {
    id,
    model: models.find((model) => model.id === id),
    effort: settings?.defaultEffort ?? null,
    effortAuto: settings?.defaultEffortAuto ?? false,
    configured,
  };
}

export function modelPreferences(models: ReadonlyArray<VisibleModel>): ModelPreference[] {
  return models.map((model) => ({
    id: model.id,
    name: model.custom && model.name !== model.id ? model.name : null,
    custom: model.custom,
    favorite: model.favorite,
    enabled: model.enabled,
  }));
}

export function parseLaunchArguments(text: string): string[] {
  const args: string[] = [];
  let current = "";
  let started = false;
  let quote: "'" | '"' | null = null;

  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;

    if (quote === "'") {
      if (char === "'") quote = null;
      else current += char;

      continue;
    }

    if (char === "\\" && index + 1 < text.length) {
      const next = text[index + 1]!;

      if (quote === '"' && next !== '"' && next !== "\\") current += char;
      else {
        current += next;
        index++;
      }

      started = true;

      continue;
    }

    if (quote === '"') {
      if (char === '"') quote = null;
      else current += char;

      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) args.push(current);
      current = "";
      started = false;
    } else {
      current += char;
      started = true;
    }
  }

  if (started) args.push(current);

  return args;
}

export function formatLaunchArguments(args: ReadonlyArray<string>): string {
  return args
    .map((arg) =>
      arg !== "" && !/[\s'"\\]/.test(arg)
        ? arg
        : `"${arg.replace(/["\\]/g, (char) => `\\${char}`)}"`,
    )
    .join(" ");
}
