import { create } from "zustand";

type SelectionKind = "mission" | "archived" | "project" | "agent";

type SelectionKey = `${SelectionKind}:${string}`;

export type BulkAction = "archive" | "delete";

type SidebarSelectionState = {
  selected: ReadonlySet<string>;
  anchor: string | null;
  menuTargets: ReadonlySet<string>;
  confirmation: { action: BulkAction; targets: ReadonlySet<string> };
  confirming: boolean;
  extend(key: string, listed: ReadonlyArray<string>): void;
  restart(anchor: string | null): void;
  openMenu(key: string | null, listed: ReadonlyArray<string>): void;
  confirm(action: BulkAction, targets: ReadonlySet<string>): void;
  closeConfirmation(): void;
};

const none: ReadonlySet<string> = new Set();

const kindOf = (key: string) => key.slice(0, key.indexOf(":"));

function range(anchor: string | null, key: string, listed: ReadonlyArray<string>) {
  const peers = listed.filter((item) => kindOf(item) === kindOf(key));
  const from = anchor === null ? -1 : peers.indexOf(anchor);
  const to = peers.indexOf(key);

  return from === -1 ? [key] : peers.slice(Math.min(from, to), Math.max(from, to) + 1);
}

export const useSidebarSelectionStore = create<SidebarSelectionState>()((set, get) => ({
  selected: none,
  anchor: null,
  menuTargets: none,
  confirmation: { action: "archive", targets: none },
  confirming: false,

  extend(key, listed) {
    const { selected, anchor } = get();
    const next = new Set(listed.filter((item) => selected.has(item)));

    if (next.delete(key)) {
      set({ selected: next, anchor: null });

      return;
    }

    for (const item of range(anchor, key, listed)) next.add(item);
    set({ selected: next, anchor: key });
  },

  restart(anchor) {
    set({ selected: none, anchor });
  },

  openMenu(key, listed) {
    const { selected } = get();
    const visible = new Set(listed.filter((item) => selected.has(item)));

    if (key === null || !visible.has(key)) set({ selected: none, menuTargets: none });
    else set({ selected: visible, menuTargets: visible.size > 1 ? visible : none });
  },

  confirm(action, targets) {
    set({ confirmation: { action, targets }, confirming: true });
  },

  closeConfirmation() {
    set({ confirming: false });
  },
}));

export function useSidebarSelection(key: SelectionKey | undefined) {
  const selected = useSidebarSelectionStore(
    (state) => key !== undefined && state.selected.has(key),
  );

  const bulk = useSidebarSelectionStore((state) => key !== undefined && state.menuTargets.has(key));

  return { selected, bulk };
}
