import { create } from "zustand";

interface AddAgentState {
  readonly visit: number;
  readonly open: boolean;
  start(): void;
  close(): void;
}

export const useAddAgentStore = create<AddAgentState>()((set) => ({
  visit: 0,
  open: false,
  start: () => set((state) => ({ visit: state.visit + 1, open: true })),
  close: () => set({ open: false }),
}));

export const addAgent = () => useAddAgentStore.getState().start();
