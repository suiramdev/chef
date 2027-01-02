import type { PromptMention } from "@chef/domain";
import { createContext, useContext } from "react";

declare module "@tanstack/history" {
  interface HistoryState {
    replacesTab?: string;
    newMissionDraft?: string;
    newMissionPrompt?: string;
    newMissionMentions?: ReadonlyArray<PromptMention>;
    newMissionBranches?: Readonly<Record<string, string>>;
    newMissionFindings?: { reviewId: string; findingIds: ReadonlyArray<string> };
    agentPrompt?: string;
    agentMentions?: ReadonlyArray<PromptMention>;
    newMissionDraftId?: string;
    soughtMessageId?: string;
  }
}

export const PageTabContext = createContext<string | null>(null);

export function usePageTab() {
  return useContext(PageTabContext);
}
