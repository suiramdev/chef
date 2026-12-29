import { useId, type ReactNode } from "react";

import type { Choices } from "../model/choices";
import { CheckListItemView, CheckListView } from "./CheckListView";

export function CheckList({
  label,
  choices,
  disabled,
  summary,
  children,
}: {
  label: string;
  choices: Choices;
  disabled: boolean;
  summary?: string;
  children?: ReactNode;
}) {
  const { items, picked } = choices;
  const id = useId();

  return (
    <CheckListView
      label={label}
      checked={items.filter((item) => picked.includes(item.key)).length}
      total={items.length}
      disabled={disabled}
      summary={summary}
      notice={children}
      onCheckAll={(on) => choices.pickAll(on)}
    >
      {items.map((item, index) => (
        <CheckListItemView
          key={item.key}
          id={`${id}-${index}`}
          label={item.label}
          description={item.description}
          badge={item.badge}
          checked={picked.includes(item.key)}
          disabled={disabled}
          onCheckedChange={(on) => choices.pick(item.key, on)}
        />
      ))}
    </CheckListView>
  );
}
