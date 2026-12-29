import {
  threadApprovalMode,
  threadBackgroundCompaction,
  threadCompactionWindow,
  threadGenerativeUi,
  threadSuggestPrompts,
  threadWatchPullRequests,
  type ApprovalMode,
  type CompactionWindow,
  type GenerativeUiMode,
  type ThreadSettings as Settings,
} from "@chef/domain";
import { useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { ThreadSettingsView } from "./ThreadSettingsView";

const approvalAnnouncements: Record<ApprovalMode, string> = {
  ask: "Agents now ask before acting.",
  auto: "Agents now act without asking for approval.",
  yolo: "Agents now act without ever asking for permission.",
};

const interfaceAnnouncements: Record<GenerativeUiMode, string> = {
  off: "Agents no longer show interfaces.",
  "when-asked": "Agents now show interfaces only when you ask.",
  auto: "Agents now show interfaces when they help.",
};

const compactionAnnouncements: Record<CompactionWindow, string> = {
  "200k": "Conversations now compact within 200k tokens.",
  "400k": "Conversations now compact within 400k tokens.",
  "model-max": "Conversations now use each model's whole context.",
};

export function ThreadSettings({ settings }: { settings: Settings }) {
  const [error, setError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const saving = useRef(false);
  const approvalMode = threadApprovalMode(settings);
  const interfaceMode = threadGenerativeUi(settings);
  const compactionWindow = threadCompactionWindow(settings);

  async function save(next: Settings, message: string) {
    if (saving.current) return;
    saving.current = true;
    setError(undefined);

    try {
      await desktop.request({ type: "set-thread-settings", settings: next });
      setAnnouncement(message);
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      saving.current = false;
    }
  }

  function chooseApproval(next: ApprovalMode) {
    if (next === approvalMode) return;

    void save({ ...settings, approvalMode: next }, approvalAnnouncements[next]);
  }

  function chooseInterfaces(next: GenerativeUiMode) {
    if (next === interfaceMode) return;

    void save({ ...settings, generativeUi: next }, interfaceAnnouncements[next]);
  }

  function chooseCompactionWindow(next: CompactionWindow) {
    if (next === compactionWindow) return;

    void save({ ...settings, compactionWindow: next }, compactionAnnouncements[next]);
  }

  return (
    <ThreadSettingsView
      approvalMode={approvalMode}
      interfaceMode={interfaceMode}
      compactionWindow={compactionWindow}
      backgroundCompaction={threadBackgroundCompaction(settings)}
      watchPullRequests={threadWatchPullRequests(settings)}
      suggestPrompts={threadSuggestPrompts(settings)}
      error={error}
      announcement={announcement}
      onApprovalModeChange={chooseApproval}
      onInterfaceModeChange={chooseInterfaces}
      onCompactionWindowChange={chooseCompactionWindow}
      onBackgroundCompactionChange={(backgroundCompaction) =>
        void save(
          { ...settings, backgroundCompaction },
          backgroundCompaction
            ? "Chef now compacts conversations in the background."
            : "Chef no longer compacts conversations in the background.",
        )
      }
      onWatchPullRequestsChange={(watch) =>
        void save(
          { ...settings, watchPullRequests: watch },
          watch
            ? "Chef now watches the pull requests of your missions."
            : "Chef no longer watches pull requests, except in missions that override it.",
        )
      }
      onSuggestPromptsChange={(suggestPrompts) =>
        void save(
          { ...settings, suggestPrompts },
          suggestPrompts
            ? "Chef now suggests your next prompts."
            : "Chef no longer suggests your next prompts.",
        )
      }
    />
  );
}
