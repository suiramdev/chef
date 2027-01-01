import {
  type AgentAccountSettings,
  type EffortLevel,
  type Mission,
  nameList,
  type ProjectModel,
} from "@chef/domain";
import { Option } from "effect";

import type { ResolvedAgentAccount } from "../agents/accounts";
import type { AgentModelRequest } from "../agents/request";
import { piAgentModel } from "../engines/pi/accounts";
import { piModelSelection } from "../engines/pi/session-models";
import { ThreadError } from "./errors";

export type MissionModel = Pick<Mission, "model" | "effort"> & { readonly effortAuto: boolean };

const effortChoices = (levels: ReadonlyArray<EffortLevel>, auto: boolean) =>
  nameList([...levels, ...(auto ? ["auto"] : [])]);

async function availableModels(account: ResolvedAgentAccount) {
  return (await account.pi.availableModels()).flatMap((native) => {
    const model = piAgentModel(native);

    return model ? [model] : [];
  });
}

export async function offeredProjectModel(
  account: ResolvedAgentAccount,
  saved: ProjectModel,
  preferences: AgentAccountSettings["models"],
): Promise<MissionModel | null> {
  if (preferences.some(({ id, enabled }) => id === saved.model && !enabled)) return null;

  const found = (await availableModels(account)).find((item) => item.id === saved.model);

  if (!found) return null;

  return {
    model: saved.model,
    effort:
      saved.effort !== null && found.effortLevels.includes(saved.effort) ? saved.effort : null,
    effortAuto:
      saved.effortAuto && found.effortLevels.length > 0 && (await account.pi.hasClassifier()),
  };
}

async function modelOf(account: ResolvedAgentAccount, model: string) {
  const selection = Option.getOrUndefined(piModelSelection(model));
  const native =
    selection && (await account.pi.availableModel(selection.provider, selection.modelId));

  const found = native ? piAgentModel(native) : null;

  if (found) return found;

  const models = await availableModels(account);

  throw new ThreadError(
    `${model} isn't available on this mission's agent account. ${models.length ? `Choose one of: ${nameList(models.map((item) => item.id))}.` : "It has no models yet."}`,
    "account",
  );
}

export async function chosenModel(
  account: ResolvedAgentAccount,
  request: AgentModelRequest,
  base: Pick<Mission, "model">,
  fallback: string | null,
): Promise<MissionModel | undefined> {
  if (request.model === undefined && request.effort === undefined) return undefined;

  const model = request.model ?? base.model;
  const target = model ?? fallback;
  const found = request.model !== undefined ? await modelOf(account, request.model) : undefined;

  if (request.effort === undefined) return { model, effort: null, effortAuto: false };

  const checked = found ?? (target === null ? undefined : await modelOf(account, target));
  const levels = checked?.effortLevels;
  const classifier =
    levels !== undefined && levels.length > 0 && (await account.pi.hasClassifier());

  if (request.effort === "auto") {
    if (levels !== undefined && !classifier)
      throw new ThreadError(
        levels.length === 0
          ? `${target} has no effort levels, so leave effort out.`
          : `Auto effort needs a classifier model on this mission's agent account, and it has none. Choose one of: ${effortChoices(levels, false)}.`,
      );

    return { model, effort: null, effortAuto: true };
  }

  if (levels !== undefined && !levels.includes(request.effort))
    throw new ThreadError(
      levels.length === 0
        ? `${target} has no effort levels, so leave effort out.`
        : `${target} doesn't support ${request.effort} effort. Choose one of: ${effortChoices(levels, classifier)}.`,
    );

  return { model, effort: request.effort, effortAuto: false };
}
