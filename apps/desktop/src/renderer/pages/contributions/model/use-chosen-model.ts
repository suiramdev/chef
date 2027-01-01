import { ChosenModel } from "@chef/domain";
import { Option, Schema } from "effect";
import { useState } from "react";

import { useDesktopState } from "../../../shared/api";

const storageKeys = { guide: "chef.guide-writer", review: "chef.review-model" };
const StoredModel = Schema.fromJsonString(ChosenModel);

const lastModel = (use: keyof typeof storageKeys): ChosenModel | undefined =>
  Option.getOrUndefined(
    Schema.decodeUnknownOption(StoredModel)(localStorage.getItem(storageKeys[use])),
  );

export function useChosenModel(use: keyof typeof storageKeys, initial?: ChosenModel) {
  const { view } = useDesktopState();
  const accounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const [chosen, choose] = useState(() => initial ?? lastModel(use));
  const fallback = accounts.find(({ harnessId }) => harnessId === "chef") ?? accounts[0];
  const model: ChosenModel | undefined =
    chosen && accounts.some(({ id }) => id === chosen.agentAccountId)
      ? chosen
      : fallback && { agentAccountId: fallback.id, model: null, effort: null };

  return {
    model,
    choose,
    remember: () => {
      if (model) localStorage.setItem(storageKeys[use], JSON.stringify(model));
    },
  };
}
