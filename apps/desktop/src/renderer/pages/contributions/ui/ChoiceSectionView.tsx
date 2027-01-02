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
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconEdit } from "@pixilui/icons/react/edit";
import { useState, type ReactNode } from "react";

import { LabelBadge, Person } from "./item-parts";

export type ChoiceField = "reviewers" | "assignees" | "labels" | "milestone";

export const choiceFields: Record<ChoiceField, { title: string; search: string; none: string }> = {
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
        <h2 className="text-caption weight-semibold text-muted-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ChoicePickerView({
  field,
  selected,
  items,
  empty,
  busy = false,
  children,
  onOpen,
  onSave,
}: {
  field: ChoiceField;
  selected: ReadonlyArray<string>;
  items: ReadonlyArray<string>;
  empty: string;
  busy?: boolean;
  children?(name: string): ReactNode;
  onOpen(): void;
  onSave(names: ReadonlyArray<string>): void;
}) {
  const [picked, setPicked] = useState<ReadonlyArray<string>>();
  const { title, search } = choiceFields[field];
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
      <WithTooltip label={`Edit ${title.toLowerCase()}`}>
        <ComboboxTrigger
          disabled={busy}
          render={(props) => (
            <Button
              {...props}
              variant="ghost"
              size="icon-sm"
              loading={busy}
              aria-label={`Edit ${title.toLowerCase()}`}
            >
              <IconEdit aria-hidden="true" />
            </Button>
          )}
        />
      </WithTooltip>
      <ComboboxContent align="end" className="w-64">
        <ComboboxInput showTrigger={false} placeholder={search} aria-label={search} />
        <ComboboxEmpty>{empty}</ComboboxEmpty>
        <ComboboxList>
          {(name: string) => (
            <ComboboxItem key={name} value={name}>
              {children?.(name)}
              <span className="truncate">{name}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

export function ChoiceSectionView({
  field,
  picker,
  children,
}: {
  field: ChoiceField;
  picker?: ReactNode;
  children?: ReactNode;
}) {
  const { title, none } = choiceFields[field];

  return (
    <DetailSection title={title} action={picker}>
      {children ?? <p className="text-body text-muted-foreground">{none}</p>}
    </DetailSection>
  );
}

export function PeopleView({ names, viewer }: { names: ReadonlyArray<string>; viewer?: string }) {
  return (
    <ul className="flex flex-col gap-2 text-body">
      {names.map((name) => (
        <li key={name}>
          <Person name={name} viewer={viewer} you={viewer !== undefined} />
        </li>
      ))}
    </ul>
  );
}

export function LabelsView({ children }: { children: ReactNode }) {
  return <ul className="flex flex-wrap gap-1.5">{children}</ul>;
}

export function LabelView({ name, color }: { name: string; color: string }) {
  return (
    <li className="max-w-full">
      <LabelBadge name={name} color={color} />
    </li>
  );
}

export function MilestoneView({ name }: { name: string | undefined }) {
  return <p className="text-body wrap-break-word">{name}</p>;
}
