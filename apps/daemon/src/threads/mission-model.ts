import { type EffortLevel, type Mission, nameList } from "@chef/domain";

import type { ResolvedAgentAccount } from "../agents/accounts";
import type { AgentModelRequest } from "../agents/request";
import { splitModel } from "../engines/adapter/catalog";
import { judges } from "../engines/adapter/judge";
import { ThreadError } from "./errors";

export type MissionModel = Pick<Mission, "model" | "effort"> & { readonly effortAuto: boolean };

const effortChoices = (levels: ReadonlyArray<EffortLevel>, auto: boolean) =>
  nameList([...levels, ...(auto ? ["auto"] : [])]);

async function modelOf(account: ResolvedAgentAccount, model: string) {
  const models = await account.runtime.availableModels();
  const found = models.find(({ id }) => id === model);

  if (found) return found;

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
  const agent = target === null ? undefined : splitModel(target)?.agent;
  const judged =
    levels !== undefined &&
    levels.length > 0 &&
    (await account.runtime.availableModels()).some(
      (candidate) => splitModel(candidate.id)?.agent === agent && judges(candidate),
    );

  if (request.effort === "auto") {
    if (levels !== undefined && !judged)
      throw new ThreadError(
        levels.length === 0
          ? `${target} has no effort levels, so leave effort out.`
          : `Auto effort needs a small model from the same agent, and it has none. Choose one of: ${effortChoices(levels, false)}.`,
      );

    return { model, effort: null, effortAuto: true };
  }

  if (levels !== undefined && !levels.includes(request.effort))
    throw new ThreadError(
      levels.length === 0
        ? `${target} has no effort levels, so leave effort out.`
        : `${target} doesn't support ${request.effort} effort. Choose one of: ${effortChoices(levels, judged)}.`,
    );

  return { model, effort: request.effort, effortAuto: false };
}
