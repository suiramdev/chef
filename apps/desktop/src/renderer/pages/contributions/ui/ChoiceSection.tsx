import type { ForgeLabel, ForgeRepositoryTarget } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@chef/ui/components/combobox";
import { Spinner } from "@chef/ui/components/spinner";
import { IconEdit } from "@pixilui/icons/react/edit";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import type { RepositoryChoicesLoad } from "../model/use-repository-choices";
import { LabelDot, PersonAvatar } from "./item-parts";

export type ChoiceField = "reviewers" | "assignees" | "labels" | "milestone";

type Save = (names: ReadonlyArray<string>) => Promise<void> | void;

const fields: Record<ChoiceField, { title: string; search: string; none: string }> = {
  reviewers: { title: "Reviewers", search: "Search people", none: "None yet" },
  assignees: { title: "Assignees", search: "Search people", none: "None yet" },
  labels: { title: "Labels", search: "Search labels", none: "None yet" },
  milestone: { title: "Milestone", search: "Search milestones", none: "None yet" },
};

const same = (left: ReadonlyArray<string>, right: ReadonlyArray<string>) =>
  left.length === right.length && left.every((name) => right.includes(name));

export function DetailSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2 border-t py-3">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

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
  const [picked, setPicked] = useState<ReadonlyArray<string>>();
  const { title, search } = fields[field];
  const choices = load?.choices;
  const labels = new Map(choices?.labels.map((label) => [label.name, label.color]));
  const offered =
    field === "labels"
      ? [...labels.keys()]
      : field === "milestone"
        ? (choices?.milestones ?? [])
        : (choices?.people ?? []);

  const items = [...new Set([...selected, ...offered])].filter((name) => name !== exclude);
  const value = picked ?? selected;

  function change(next: ReadonlyArray<string>) {
    setPicked(field === "milestone" ? next.filter((name) => !value.includes(name)) : next);
  }

  return (
    <Combobox
      multiple
      items={items}
      value={[...value]}
      onValueChange={change}
      onOpenChange={(open) => {
        if (open) return onOpen();
        if (picked && !same(picked, selected)) onSave(picked);
        setPicked(undefined);
      }}
    >
      <ComboboxTrigger
        disabled={busy}
        render={(props) => (
          <Button
            {...props}
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit ${title.toLowerCase()}`}
          >
            {busy ? <Spinner aria-hidden /> : <IconEdit aria-hidden="true" />}
          </Button>
        )}
      />
      <ComboboxContent align="end" className="w-64">
        <ComboboxInput showTrigger={false} placeholder={search} aria-label={search} />
        <ComboboxEmpty>
          {load?.error ?? (load?.loading === false ? "Nothing matches." : "Loading…")}
        </ComboboxEmpty>
        <ComboboxList>
          {(name: string) => (
            <ComboboxItem key={name} value={name}>
              {field === "labels" ? (
                <LabelDot color={labels.get(name) ?? ""} />
              ) : field === "milestone" ? null : (
                <PersonAvatar name={name} />
              )}
              <span className="truncate">{name}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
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
  const { title, none } = fields[field];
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
    <DetailSection
      title={title}
      action={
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
      {shown.length > 0 ? children(shown) : <p className="text-sm text-muted-foreground">{none}</p>}
    </DetailSection>
  );
}

export function labelsNamed(
  names: ReadonlyArray<string>,
  known: ReadonlyArray<ForgeLabel>,
): ReadonlyArray<ForgeLabel> {
  return names.map((name) => known.find((label) => label.name === name) ?? { name, color: "" });
}
