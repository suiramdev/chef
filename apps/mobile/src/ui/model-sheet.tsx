import type { ModelTraits, VisibleModel } from "@chef/client-runtime/agent-models";
import { effortLabels, supportedTraits } from "@chef/client-runtime/agent-models";
import type { EffortLevel } from "@chef/domain";
import { useState } from "react";

import { type ModelCatalog, modelLabel, providerIdOf } from "../model/models";
import { Chip } from "./controls";
import { Row } from "./list";
import { ModelRowView, ModelSheetView } from "./model-sheet-view";

export type ModelChoice = { readonly model: string | null; readonly traits: ModelTraits };

export function ModelSheet({
  open,
  title = "Model",
  catalog,
  choice,
  allowDefault = true,
  onClose,
  onChange,
}: {
  readonly open: boolean;
  readonly title?: string;
  readonly catalog: ModelCatalog;
  readonly choice: ModelChoice;
  readonly allowDefault?: boolean;
  readonly onClose: () => void;
  readonly onChange: (choice: ModelChoice) => void;
}) {
  const [query, setQuery] = useState("");
  const { models, standard, hasClassifier } = catalog;
  const current: VisibleModel | undefined =
    choice.model === null ? standard.model : models.find((model) => model.id === choice.model);

  const levels = current?.effortLevels ?? [];
  const needle = query.trim().toLowerCase();
  const shown = models
    .filter((model) => model.enabled || model.id === choice.model)
    .filter((model) => `${model.name} ${model.id}`.toLowerCase().includes(needle))
    .toSorted((left, right) => Number(right.favorite) - Number(left.favorite));

  const pick = (model: string | null) => {
    const next = model === null ? standard.model : models.find((known) => known.id === model);

    onChange({ model, traits: supportedTraits(next, choice.traits, hasClassifier) });
  };

  const setEffort = (effort: EffortLevel | null, auto = false) =>
    onChange({ model: choice.model, traits: { effort, auto } });

  return (
    <ModelSheetView
      open={open}
      title={title}
      efforts={
        levels.length > 0 ? (
          <>
            <Chip
              label="Default"
              active={!choice.traits.auto && choice.traits.effort === null}
              onPress={() => setEffort(null)}
            />
            {hasClassifier ? (
              <Chip
                label="Auto"
                active={choice.traits.auto}
                onPress={() => setEffort(null, true)}
              />
            ) : null}
            {levels.map((level) => (
              <Chip
                key={level}
                label={effortLabels[level]}
                active={!choice.traits.auto && choice.traits.effort === level}
                onPress={() => setEffort(level)}
              />
            ))}
          </>
        ) : null
      }
      auto={choice.traits.auto}
      searchable={models.length > 6}
      query={query}
      onQuery={setQuery}
      problem={models.length === 0 ? catalog.error : null}
      onRetry={() => void catalog.refresh()}
      loading={catalog.loading}
      empty={
        !catalog.loading && shown.length === 0 && !catalog.error
          ? needle
            ? "No models match"
            : "No models available"
          : null
      }
      onClose={onClose}
    >
      {allowDefault && needle === "" ? (
        <Row
          icon="model"
          title="Default"
          detail={modelLabel(catalog, null)}
          trail={choice.model === null ? "check" : undefined}
          onPress={() => pick(null)}
        />
      ) : null}
      {shown.map((model) => (
        <ModelRowView
          key={model.id}
          name={model.name}
          detail={model.description || providerIdOf(model.id)}
          provider={providerIdOf(model.id)}
          favorite={model.favorite}
          chosen={choice.model === model.id}
          onPress={() => pick(model.id)}
        />
      ))}
    </ModelSheetView>
  );
}
