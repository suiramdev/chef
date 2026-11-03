import { createContext, useContext } from "react";

declare module "@tanstack/history" {
  interface HistoryState {
    replacesTab?: string;
    newTaskDraft?: string;
    newTaskPrompt?: string;
    newTaskDraftId?: string;
  }
}

export const PageTabContext = createContext<string | null>(null);

export function usePageTab() {
  return useContext(PageTabContext);
}
