import { Option, Schema } from "effect";
import { useState } from "react";

const ReadSections = Schema.fromJsonString(Schema.Array(Schema.String));

const storageKey = (itemId: string) => `chef.read-sections:${itemId}`;

const readSections = (itemId: string): ReadonlySet<string> =>
  new Set(
    Schema.decodeUnknownOption(ReadSections)(localStorage.getItem(storageKey(itemId))).pipe(
      Option.getOrElse((): ReadonlyArray<string> => []),
    ),
  );

export function useReadSections(itemId: string) {
  const [read, setRead] = useState(() => readSections(itemId));

  function setSectionRead(sectionId: string, seen: boolean) {
    const next = new Set(read);

    if (seen) next.add(sectionId);
    else next.delete(sectionId);

    localStorage.setItem(storageKey(itemId), JSON.stringify([...next]));
    setRead(next);
  }

  return { read, setSectionRead };
}
