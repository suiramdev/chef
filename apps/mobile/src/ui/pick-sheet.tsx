import { type ReactNode, useState } from "react";

import { SearchField } from "./field";
import { Group, Note, Row } from "./list";
import { Sheet } from "./sheet";

export type PickOption<Value> = {
  readonly value: Value;
  readonly label: string;
  readonly detail?: string;
  readonly media?: ReactNode;
  readonly disabled?: boolean;
};

export function PickSheet<Value extends string | null>({
  open,
  title,
  options,
  value,
  search,
  empty = "Nothing to choose here.",
  note,
  onClose,
  onPick,
  children,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly options: ReadonlyArray<PickOption<Value>>;
  readonly value: Value | undefined;
  readonly search?: string;
  readonly empty?: string;
  readonly note?: string;
  readonly onClose: () => void;
  readonly onPick: (value: Value) => void;
  readonly children?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = options.filter((option) => option.label.toLowerCase().includes(needle));

  return (
    <Sheet open={open} title={title} onClose={onClose}>
      {search && options.length > 7 ? (
        <SearchField value={query} onChangeText={setQuery} placeholder={search} />
      ) : null}
      {shown.length > 0 ? (
        <Group>
          {shown.slice(0, 80).map((option) => (
            <Row
              key={option.value ?? "none"}
              title={option.label}
              detail={option.detail}
              media={option.media}
              tone={option.disabled ? "dim" : "default"}
              trail={option.value === value ? "check" : undefined}
              onPress={
                option.disabled
                  ? undefined
                  : () => {
                      onPick(option.value);
                      setQuery("");
                      onClose();
                    }
              }
            />
          ))}
        </Group>
      ) : (
        <Note>{needle ? "Nothing matches." : empty}</Note>
      )}
      {note ? <Note>{note}</Note> : null}
      {children}
    </Sheet>
  );
}

export function MultiPickSheet({
  open,
  title,
  options,
  values,
  search,
  empty = "Nothing to choose here.",
  onClose,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly options: ReadonlyArray<PickOption<string>>;
  readonly values: ReadonlyArray<string>;
  readonly search?: string;
  readonly empty?: string;
  readonly onClose: (values: ReadonlyArray<string>) => void;
}) {
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<ReadonlyArray<string> | null>(null);
  const chosen = draft ?? values;
  const needle = query.trim().toLowerCase();
  const shown = options.filter((option) => option.label.toLowerCase().includes(needle));

  return (
    <Sheet
      open={open}
      title={title}
      onClose={() => {
        onClose(chosen);
        setDraft(null);
        setQuery("");
      }}
    >
      {search && options.length > 7 ? (
        <SearchField value={query} onChangeText={setQuery} placeholder={search} />
      ) : null}
      {shown.length > 0 ? (
        <Group>
          {shown.slice(0, 120).map((option) => (
            <Row
              key={option.value}
              title={option.label}
              detail={option.detail}
              media={option.media}
              trail={chosen.includes(option.value) ? "check" : undefined}
              onPress={() =>
                setDraft(
                  chosen.includes(option.value)
                    ? chosen.filter((value) => value !== option.value)
                    : [...chosen, option.value],
                )
              }
            />
          ))}
        </Group>
      ) : (
        <Note>{needle ? "Nothing matches." : empty}</Note>
      )}
    </Sheet>
  );
}
