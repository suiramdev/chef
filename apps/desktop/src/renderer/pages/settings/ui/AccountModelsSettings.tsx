import { IconStar as IconStarFilled } from "@central-icons-react/round-filled-radius-3-stroke-2/IconStar";
import { IconArrowDown } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowDown";
import { IconArrowUp } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUp";
import { IconPlusSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusSmall";
import { IconStar } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconStar";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import type { AgentAccountSettings } from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { useEffect, useId, useRef, useState } from "react";

import { modelPreferences, visibleModels, type VisibleModel } from "../../../entities/agent-model";
import { desktop, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { SettingsSection, settingsCard } from "./SettingsLayout";

export function AccountModelsSettings({
  agentAccountId,
  settings,
}: {
  agentAccountId: string;
  settings: AgentAccountSettings;
}) {
  const id = useId();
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
      <li key={model.id} className="flex h-10 items-center gap-2 px-3">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Favorite ${model.name}`}
          aria-pressed={model.favorite}
          onClick={() => update(model.id, { favorite: !model.favorite })}
        >
          {model.favorite ? (
            <IconStarFilled aria-hidden="true" className="text-favorite" />
          ) : (
            <IconStar aria-hidden="true" className="text-muted-foreground" />
          )}
        </Button>
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="truncate text-sm">{model.name}</span>
          {model.name !== model.id && (
            <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
              {model.id}
            </span>
          )}
        </div>
        {tags.length > 0 && (
          <span className="shrink-0 text-xs text-muted-foreground">{tags.join(" · ")}</span>
        )}
        <div className="flex shrink-0 items-center">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Move ${model.name} up`}
            disabled={index <= 0}
            onClick={() => move(model, group, -1)}
          >
            <IconArrowUp aria-hidden="true" className="text-muted-foreground" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Move ${model.name} down`}
            disabled={index >= group.length - 1}
            onClick={() => move(model, group, 1)}
          >
            <IconArrowDown aria-hidden="true" className="text-muted-foreground" />
          </Button>
        </div>
        <Switch
          size="sm"
          aria-label={`Show ${model.name}`}
          checked={model.enabled}
          onCheckedChange={(enabled: boolean) => update(model.id, { enabled })}
        />
        {model.custom && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${model.name}`}
            onClick={() => void persist(models.filter((item) => item.id !== model.id))}
          >
            <IconTrashCan aria-hidden="true" className="text-muted-foreground" />
          </Button>
        )}
      </li>
    );
  }

  function group(title: string, items: VisibleModel[]) {
    if (items.length === 0) return null;

    return (
      <div>
        <h4
          id={`${id}-${title}`}
          className="px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground"
        >
          {title}
        </h4>
        <ul aria-labelledby={`${id}-${title}`}>{items.map(row)}</ul>
      </div>
    );
  }

  return (
    <SettingsSection title="Models">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Input
            aria-label="Filter models"
            placeholder="Filter models"
            className="max-w-64 flex-1"
            autoComplete="off"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          <span className="ml-auto shrink-0 text-xs text-muted-foreground">
            {models.length} {models.length === 1 ? "model" : "models"} · {favoriteCount}{" "}
            {favoriteCount === 1 ? "favorite" : "favorites"}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={models.length === 0}
            onClick={() =>
              void persist(models.map((model) => ({ ...model, enabled: allDisabled })))
            }
          >
            {allDisabled ? "Enable all" : "Disable all"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={adding}
            onClick={() => {
              setAdding((open) => !open);
              setAddError(undefined);
            }}
          >
            <IconPlusSmall aria-hidden="true" />
            Add custom model
          </Button>
        </div>
        {adding && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void addCustom();
            }}
          >
            <Input
              autoFocus
              aria-label="Model ID"
              placeholder="Model ID"
              className="w-56"
              autoComplete="off"
              spellCheck={false}
              required
              value={customId}
              aria-invalid={addError ? true : undefined}
              aria-describedby={addError ? `${id}-add-error` : undefined}
              onChange={(event) => setCustomId(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setAdding(false);
              }}
            />
            <Input
              aria-label="Display name (optional)"
              placeholder="Display name (optional)"
              className="w-56"
              autoComplete="off"
              value={customName}
              onChange={(event) => setCustomName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setAdding(false);
              }}
            />
            <Button type="submit" size="sm">
              {saving && <Spinner />}Add model
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            {addError && (
              <div id={`${id}-add-error`} role="alert" className="w-full text-xs text-destructive">
                {addError}
              </div>
            )}
          </form>
        )}
        {error && (
          <div role="alert" className="text-xs text-destructive">
            {error}
          </div>
        )}
        <div className={`${settingsCard} pb-1`}>
          {!catalog && (!load || load.loading) ? (
            <div role="status" className="flex items-center px-3 py-2.5 text-sm">
              <ThinkingShimmer>Loading models…</ThinkingShimmer>
            </div>
          ) : (
            (load?.error || catalog?.status === "unavailable") && (
              <div role="alert" className="px-3 py-2.5 text-sm">
                {load?.error ?? catalog?.message ?? "Models are unavailable."} Custom models can
                still be managed.
              </div>
            )
          )}
          {models.length > 0 && favorites.length === 0 && others.length === 0 && (
            <div className="px-3 py-2.5 text-sm text-muted-foreground">
              No models match “{filter}”.
            </div>
          )}
          {models.length === 0 && catalog?.status === "available" && !load?.error && (
            <div className="px-3 py-2.5 text-sm text-muted-foreground">
              No models found. Add a custom model to use one.
            </div>
          )}
          {group("Favorites", favorites)}
          {group("All", others)}
        </div>
      </div>
    </SettingsSection>
  );
}
