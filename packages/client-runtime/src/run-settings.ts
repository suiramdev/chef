import type { Bot, EffortLevel, Mission } from "@chef/domain";

import type { ProviderDefault } from "./agent-models";

export interface MissionRunSettings {
  model: string | null;
  effort: EffortLevel | "auto" | null;
}

export function missionRunSettings(
  mission: Pick<Mission, "model" | "effort" | "effortAuto">,
  owner: Pick<Bot, "model" | "effort"> | undefined,
  account: Pick<ProviderDefault, "id" | "effort" | "effortAuto">,
): MissionRunSettings {
  const model = mission.model ?? owner?.model ?? account.id;

  if (mission.effortAuto) return { model, effort: "auto" };
  if (mission.effort !== null) return { model, effort: mission.effort };
  if (mission.model !== null) return { model, effort: null };
  if (owner && (owner.model !== null || owner.effort !== null))
    return { model, effort: owner.effort };

  return { model, effort: account.effortAuto ? "auto" : account.effort };
}
