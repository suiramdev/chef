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
import { useId, type ReactNode } from "react";

export function PickField({
  label,
  placeholder,
  search,
  empty,
  items,
  value,
  disabled,
  itemLabel = (item) => item,
  children,
  onChange,
}: {
  label: string;
  placeholder: string;
  search: string;
  empty: string;
  items: ReadonlyArray<string>;
  value: string | null;
  disabled: boolean;
  itemLabel?(item: string): string;
  children?(item: string): ReactNode;
  onChange(value: string): void;
}) {
  const id = useId();

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <span id={id} className="text-body weight-semibold">
        {label}
      </span>
      <Combobox
        items={items}
        itemToStringLabel={itemLabel}
        value={value}
        disabled={disabled}
        onValueChange={(next: string | null) => {
          if (next) onChange(next);
        }}
      >
        <ComboboxTrigger
          render={<Button variant="outline" className="w-full" />}
          aria-label={`${label}: ${value ? itemLabel(value) : placeholder}`}
        >
          <span
            className={`min-w-0 flex-1 truncate text-start ${value ? "" : "text-muted-foreground"}`}
          >
            {value ? itemLabel(value) : placeholder}
          </span>
        </ComboboxTrigger>
        <ComboboxContent className="min-w-64">
          <ComboboxInput showTrigger={false} placeholder={search} aria-label={search} />
          <ComboboxEmpty>{empty}</ComboboxEmpty>
          <ComboboxList>
            {(item: string) => (
              <ComboboxItem key={item} value={item}>
                {children ? children(item) : <span className="truncate">{itemLabel(item)}</span>}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}

export function BranchOption({ branch, missionName }: { branch: string; missionName?: string }) {
  return (
    <span className="flex min-w-0 flex-1 items-baseline gap-2">
      <span className="truncate font-mono text-caption">{branch}</span>
      {missionName !== undefined && (
        <span className="min-w-0 truncate text-caption text-muted-foreground">{missionName}</span>
      )}
    </span>
  );
}
