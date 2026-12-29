import {
  modelPreferences,
  visibleModels,
  type VisibleModel,
} from "@chef/client-runtime/agent-models";
import type { AgentAccountSettings } from "@chef/domain";
import { useEffect, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import {
  AccountModelsSettingsView,
  AddCustomModelForm,
  ModelGroup,
  ModelsLoading,
  ModelsNote,
  ModelsProblem,
  ModelToggleRow,
} from "./AccountModelsSettingsView";

export function AccountModelsSettings({
  agentAccountId,
  settings,
}: {
  agentAccountId: string;
  settings: AgentAccountSettings;
}) {
  const { accountModels, loadAccountModels } = useEnvironmentStore();
  const load = accountModels[agentAccountId];
  const catalog = load?.models;
  const models = visibleModels(catalog, settings.models);
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const [customId, setCustomId] = useState("");
  const [customName, setCustomName] = useState("");
  const [addError, setAddError] = useState<string>();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    loadAccountModels(agentAccountId);
  }, [agentAccountId, loadAccountModels]);

  const query = filter.trim().toLowerCase();
  const shown = models.filter(
    (model) =>
      !query || model.name.toLowerCase().includes(query) || model.id.toLowerCase().includes(query),
  );

  const favorites = shown.filter((model) => model.favorite);
  const others = shown.filter((model) => !model.favorite);
  const favoriteCount = models.filter((model) => model.favorite).length;
  const allDisabled = models.length > 0 && models.every((model) => !model.enabled);

  async function persist(next: VisibleModel[]) {
    if (savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    setError(undefined);

    try {
      await desktop.request({
        type: "set-agent-account-models",
        agentAccountId,
        models: modelPreferences(next),
      });

      return true;
    } catch (cause) {
      setError(userMessage(cause));

      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function update(modelId: string, change: Partial<VisibleModel>) {
    void persist(models.map((model) => (model.id === modelId ? { ...model, ...change } : model)));
  }

  function move(model: VisibleModel, group: VisibleModel[], offset: -1 | 1) {
    const neighbor = group[group.findIndex((item) => item.id === model.id) + offset];

    if (!neighbor) return;
    const index = models.findIndex((item) => item.id === model.id);
    const target = models.findIndex((item) => item.id === neighbor.id);
    const next = [...models];

    [next[index], next[target]] = [next[target]!, next[index]!];
    void persist(next);
  }

  async function addCustom() {
    const modelId = customId.trim();
    const name = customName.trim();

    if (!modelId) return setAddError("Enter a model ID.");
    if (/\s/.test(modelId)) return setAddError("Model IDs cannot contain spaces.");
    if (modelId.length > 256)
      return setAddError("Shorten the model ID to 256 characters or fewer.");

    if (name.length > 128) return setAddError("Shorten the name to 128 characters or fewer.");
    if (models.some((model) => model.id === modelId))
      return setAddError(`A model with the ID ${modelId} already exists.`);

    setAddError(undefined);
    const saved = await persist([
      ...models,
      {
        id: modelId,
        name: name || modelId,
        description: "",
        custom: true,
        favorite: false,
        enabled: true,
        reasoning: false,
        effortLevels: [],
      },
    ]);

    if (saved) {
      setAdding(false);
      setCustomId("");
      setCustomName("");
    }
  }

  function row(model: VisibleModel) {
    const group = models.filter((item) => item.favorite === model.favorite);
    const index = group.findIndex((item) => item.id === model.id);
    const tags = [model.reasoning && "Reasoning", model.custom && "Custom"].filter(Boolean);

    return (
      <ModelToggleRow
        key={model.id}
        modelId={model.id}
        name={model.name}
        tags={tags.join(" · ")}
        favorite={model.favorite}
        enabled={model.enabled}
        first={index <= 0}
        last={index >= group.length - 1}
        onFavorite={() => update(model.id, { favorite: !model.favorite })}
        onMove={(offset) => move(model, group, offset)}
        onEnabledChange={(enabled) => update(model.id, { enabled })}
        onRemove={
          model.custom
            ? () => void persist(models.filter((item) => item.id !== model.id))
            : undefined
        }
      />
    );
  }

  return (
    <AccountModelsSettingsView
      filter={filter}
      models={models.length}
      favorites={favoriteCount}
      allDisabled={allDisabled}
      adding={adding}
      addForm={
        adding && (
          <AddCustomModelForm
            modelId={customId}
            name={customName}
            error={addError}
            saving={saving}
            onModelIdChange={setCustomId}
            onNameChange={setCustomName}
            onSubmit={() => void addCustom()}
            onClose={() => setAdding(false)}
          />
        )
      }
      error={error}
      onFilterChange={setFilter}
      onToggleAll={() => void persist(models.map((model) => ({ ...model, enabled: allDisabled })))}
      onToggleAdding={() => {
        setAdding((open) => !open);
        setAddError(undefined);
      }}
    >
      {!catalog && (!load || load.loading) ? (
        <ModelsLoading />
      ) : (
        (load?.error || catalog?.status === "unavailable") && (
          <ModelsProblem message={load?.error ?? catalog?.message ?? "Models are unavailable."} />
        )
      )}
      {models.length > 0 && favorites.length === 0 && others.length === 0 && (
        <ModelsNote>No models match “{filter}”.</ModelsNote>
      )}
      {models.length === 0 && catalog?.status === "available" && !load?.error && (
        <ModelsNote>No models found. Add a custom model to use one.</ModelsNote>
      )}
      {favorites.length > 0 && <ModelGroup title="Favorites">{favorites.map(row)}</ModelGroup>}
      {others.length > 0 && <ModelGroup title="All">{others.map(row)}</ModelGroup>}
    </AccountModelsSettingsView>
  );
}
