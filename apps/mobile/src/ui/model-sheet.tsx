import type { ModelTraits, VisibleModel } from "@chef/client-runtime/agent-models";
import { effortLabels, supportedTraits } from "@chef/client-runtime/agent-models";
import type { EffortLevel } from "@chef/domain";
import { useState } from "react";
import { View } from "react-native";

import { type ModelCatalog, modelLabel, providerIdOf } from "../model/models";
import { Chip, ChipStrip } from "./controls";
import { Loading, Problem } from "./feedback";
import { SearchField } from "./field";
import { Icon } from "./icon";
import { Group, Note, Row, SectionHeader } from "./list";
import { ProviderLogo } from "./provider-logo";
import { Sheet } from "./sheet";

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
    <Sheet open={open} title={title} onClose={onClose}>
      {levels.length > 0 ? (
        <>
          <ChipStrip>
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
          </ChipStrip>
          <Note>
            {choice.traits.auto
              ? "Auto picks the effort from what you ask."
              : "How long the model thinks before it answers."}
          </Note>
        </>
      ) : null}
      {models.length > 6 ? (
        <SearchField value={query} onChangeText={setQuery} placeholder="Search models" />
      ) : (
        <View style={{ height: 8 }} />
      )}
      {catalog.error && models.length === 0 ? (
        <Problem message={catalog.error} onRetry={() => void catalog.refresh()} />
      ) : null}
      {catalog.loading ? <Loading label="Loading models" /> : null}
      <Group>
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
          <Row
            key={model.id}
            media={<ProviderLogo provider={providerIdOf(model.id)} />}
            title={model.name}
            detail={model.description || providerIdOf(model.id)}
            detailLines={1}
            control={model.favorite ? <Icon icon="star" size={17} /> : undefined}
            trail={choice.model === model.id ? "check" : undefined}
            onPress={() => pick(model.id)}
          />
        ))}
      </Group>
      {!catalog.loading && shown.length === 0 && !catalog.error ? (
        <SectionHeader title={needle ? "No models match" : "No models available"} />
      ) : null}
    </Sheet>
  );
}
