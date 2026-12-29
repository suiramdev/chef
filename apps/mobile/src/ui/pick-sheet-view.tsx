import type { ReactNode } from "react";

import { SearchField } from "./field";
import { Group, Note } from "./list";
import { Sheet } from "./sheet";

export function PickSheetView({
  open,
  title,
  search,
  query = "",
  onQuery,
  empty,
  note,
  extra,
  onClose,
  children,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly search?: string | null;
  readonly query?: string;
  readonly onQuery: (query: string) => void;
  readonly empty?: string | null;
  readonly note?: string;
  readonly extra?: ReactNode;
  readonly onClose: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      {search ? <SearchField value={query} onChangeText={onQuery} placeholder={search} /> : null}
      {empty ? <Note>{empty}</Note> : <Group>{children}</Group>}
      {note ? <Note>{note}</Note> : null}
      {extra}
    </Sheet>
  );
}
