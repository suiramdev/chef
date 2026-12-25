import { create } from "zustand";

import type { InterfacePart } from "./inspect";

type InspectorState = {
  readonly picking: boolean;
  readonly parts: ReadonlyArray<InterfacePart> | null;
  start(): void;
  pick(parts: ReadonlyArray<InterfacePart>): void;
  stop(): void;
};

export const useInspector = create<InspectorState>()((set) => ({
  picking: false,
  parts: null,
  start: () => set({ picking: true, parts: null }),
  pick: (parts) => set({ picking: false, parts }),
  stop: () => set({ picking: false, parts: null }),
}));
