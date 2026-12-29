import type { ForgeLabel, ForgeRepositoryTarget } from "@chef/domain";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import type { RepositoryChoicesLoad } from "../model/use-repository-choices";
import {
  choiceFields,
  ChoicePickerView,
  ChoiceSectionView,
  type ChoiceField,
} from "./ChoiceSectionView";
import { LabelDot, PersonAvatar } from "./item-parts";

type Save = (names: ReadonlyArray<string>) => Promise<void> | void;

function ChoicePicker({
  field,
  selected,
  load,
  exclude,
  busy,
  onOpen,
  onSave,
}: {
  field: ChoiceField;
  selected: ReadonlyArray<string>;
  load: RepositoryChoicesLoad | undefined;
  exclude: string | null;
  busy: boolean;
  onOpen(): void;
  onSave(names: ReadonlyArray<string>): void;
}) {
  const choices = load?.choices;
  const labels = new Map(choices?.labels.map((label) => [label.name, label.color]));
  const offered =
    field === "labels"
      ? [...labels.keys()]
      : field === "milestone"
        ? (choices?.milestones ?? [])
        : (choices?.people ?? []);

  const items = [...new Set([...selected, ...offered])].filter((name) => name !== exclude);

  return (
    <ChoicePickerView
      field={field}
      selected={selected}
      items={items}
      empty={load?.error ?? (load?.loading === false ? "Nothing matches." : "Loading…")}
      busy={busy}
      onOpen={onOpen}
      onSave={onSave}
    >
      {(name) =>
        field === "labels" ? (
          <LabelDot color={labels.get(name) ?? ""} />
        ) : field === "milestone" ? null : (
          <PersonAvatar name={name} />
        )
      }
    </ChoicePickerView>
  );
}

export type Choices = {
  load: RepositoryChoicesLoad | undefined;
  read(target: ForgeRepositoryTarget): void;
};

export function ChoiceSection({
  field,
  names,
  target,
  choices,
  exclude = null,
  children,
  onSave,
}: {
  field: ChoiceField;
  names: ReadonlyArray<string>;
  target: ForgeRepositoryTarget;
  choices: Choices;
  exclude?: string | null;
  children(names: ReadonlyArray<string>): ReactNode;
  onSave: Save | undefined;
}) {
  const [saving, setSaving] = useState<ReadonlyArray<string>>();
  const { title } = choiceFields[field];
  const shown = saving ?? names;

  async function save(next: ReadonlyArray<string>) {
    if (!onSave) return;
    setSaving(next);

    try {
      await onSave(next);
    } catch (failure) {
      toast.error(`Couldn’t change the ${title.toLowerCase()}`, {
        description: userMessage(failure),
      });
    } finally {
      setSaving(undefined);
    }
  }

  return (
    <ChoiceSectionView
      field={field}
      picker={
        onSave && (
          <ChoicePicker
            field={field}
            selected={shown}
            load={choices.load}
            exclude={exclude}
            busy={saving !== undefined}
            onOpen={() => choices.read(target)}
            onSave={(next) => void save(next)}
          />
        )
      }
    >
      {shown.length > 0 ? children(shown) : undefined}
    </ChoiceSectionView>
  );
}

export function labelsNamed(
  names: ReadonlyArray<string>,
  known: ReadonlyArray<ForgeLabel>,
): ReadonlyArray<ForgeLabel> {
  return names.map((name) => known.find((label) => label.name === name) ?? { name, color: "" });
}
