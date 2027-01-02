import { create } from "zustand";

type CommandPaletteState = {
  open: boolean;
  show(): void;
  close(): void;
};

export const useCommandPaletteStore = create<CommandPaletteState>()((set) => ({
  open: false,
  show: () => set({ open: true }),
  close: () => set({ open: false }),
}));

export type PaletteEntry = {
  id: string;
  label: string;
  detail?: string;
  keywords?: string;
};

export const paletteGroupLimit = 20;

const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);

export function matchingEntries<Entry extends PaletteEntry>(
  entries: ReadonlyArray<Entry>,
  query: string,
): ReadonlyArray<Entry> {
  const terms = words(query);
  const matches = (text: string) => terms.every((term) => text.toLowerCase().includes(term));
  const named = entries.filter((entry) => matches(entry.label));
  const related = entries.filter(
    (entry) =>
      !matches(entry.label) &&
      matches([entry.label, entry.detail, entry.keywords].filter(Boolean).join(" ")),
  );

  return [...named, ...related].slice(0, paletteGroupLimit);
}
