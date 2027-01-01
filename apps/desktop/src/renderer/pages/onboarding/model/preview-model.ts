import { useChefAccountModels } from "../../../features/select-model";
import { useSetupProgress } from "../../../features/setup";

export function usePreviewModel(chosen: string | null = null) {
  const { catalog } = useChefAccountModels();
  const { provider } = useSetupProgress();
  const model =
    chosen === null ? catalog.default.model : catalog.all.find(({ id }) => id === chosen);

  return provider ? (model?.name ?? "Default model") : "No model yet";
}
