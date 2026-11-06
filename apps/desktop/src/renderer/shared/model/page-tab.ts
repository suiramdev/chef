import { createContext, useContext } from "react";

declare module "@tanstack/history" {
  interface HistoryState {
    replacesTab?: string;
    newMissionDraft?: string;
    newMissionPrompt?: string;
    newMissionDraftId?: string;
  }
}

export const PageTabContext = createContext<string | null>(null);

export function usePageTab() {
  return useContext(PageTabContext);
}
