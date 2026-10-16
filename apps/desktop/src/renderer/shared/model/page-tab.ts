import { createContext, useContext } from "react";

declare module "@tanstack/history" {
  interface HistoryState {
    replacesTab?: string;
    newThreadDraft?: string;
  }
}

export const PageTabContext = createContext<string | null>(null);

export function usePageTab() {
  return useContext(PageTabContext);
}
