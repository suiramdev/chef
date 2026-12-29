import type { ApprovalMode, CompactionWindow, GenerativeUiMode } from "@chef/domain";
import { useState } from "react";

import { SwitchRow } from "../../settings/parts";
import { Group, Row, SectionHeader } from "../../ui/list";
import { PickSheet, type PickOption } from "../../ui/pick-sheet";

const approvals: ReadonlyArray<PickOption<ApprovalMode>> = [
  {
    value: "ask",
    label: "Ask",
    detail: "Agents wait for you before running commands or editing files.",
  },
  {
    value: "auto",
    label: "Auto",
    detail: "Agents run commands and edit files, except for risky actions.",
  },
  {
    value: "yolo",
    label: "YOLO",
    detail: "Agents never ask, even for dangerous commands. Use with care.",
  },
];

const interfaces: ReadonlyArray<PickOption<GenerativeUiMode>> = [
  { value: "off", label: "Off", detail: "Agents reply in text only." },
  {
    value: "when-asked",
    label: "When asked",
    detail: "Agents show charts and forms only when you ask to see something.",
  },
  {
    value: "auto",
    label: "Auto",
    detail: "Agents also show an interface when it says more than text.",
  },
];

const windows: ReadonlyArray<PickOption<CompactionWindow>> = [
  { value: "200k", label: "200k tokens" },
  { value: "400k", label: "400k tokens" },
  { value: "model-max", label: "Model maximum" },
];

export function BehaviorView({
  approvalMode,
  generativeUi,
  compactionWindow,
  backgroundCompaction,
  watchPullRequests,
  suggestPrompts,
  editable,
  onApprovalMode,
  onGenerativeUi,
  onCompactionWindow,
  onBackgroundCompaction,
  onWatchPullRequests,
  onSuggestPrompts,
}: {
  readonly approvalMode: ApprovalMode;
  readonly generativeUi: GenerativeUiMode;
  readonly compactionWindow: CompactionWindow;
  readonly backgroundCompaction: boolean;
  readonly watchPullRequests: boolean;
  readonly suggestPrompts: boolean;
  readonly editable: boolean;
  readonly onApprovalMode: (mode: ApprovalMode) => void;
  readonly onGenerativeUi: (mode: GenerativeUiMode) => void;
  readonly onCompactionWindow: (window: CompactionWindow) => void;
  readonly onBackgroundCompaction: (on: boolean) => Promise<boolean>;
  readonly onWatchPullRequests: (on: boolean) => Promise<boolean>;
  readonly onSuggestPrompts: (on: boolean) => Promise<boolean>;
}) {
  const [open, setOpen] = useState<"approvals" | "interfaces" | "window" | null>(null);

  return (
    <>
      <SectionHeader title="Permissions" />
      <Group>
        <Row
          title="Approve agent actions"
          detail={approvals.find((entry) => entry.value === approvalMode)?.detail}
          value={approvals.find((entry) => entry.value === approvalMode)?.label}
          trail={editable ? "choose" : undefined}
          onPress={editable ? () => setOpen("approvals") : undefined}
        />
      </Group>
      <SectionHeader title="Interfaces" />
      <Group>
        <Row
          title="Show interfaces"
          detail={interfaces.find((entry) => entry.value === generativeUi)?.detail}
          value={interfaces.find((entry) => entry.value === generativeUi)?.label}
          trail={editable ? "choose" : undefined}
          onPress={editable ? () => setOpen("interfaces") : undefined}
        />
      </Group>
      <SectionHeader title="Context" />
      <Group>
        <Row
          title="Compaction window"
          detail="How much a conversation holds before Chef summarizes its earlier messages"
          value={windows.find((entry) => entry.value === compactionWindow)?.label}
          trail={editable ? "choose" : undefined}
          onPress={editable ? () => setOpen("window") : undefined}
        />
        <SwitchRow
          title="Background compaction"
          detail="Compacts right after a reply that used over 80% of the window, so your next message waits less."
          value={backgroundCompaction}
          disabled={!editable}
          onChange={onBackgroundCompaction}
        />
      </Group>
      <SectionHeader title="Help" />
      <Group>
        <SwitchRow
          title="Watch pull requests"
          detail="Wakes a mission’s agent when a check fails, a reviewer comments or the branch conflicts."
          value={watchPullRequests}
          disabled={!editable}
          onChange={onWatchPullRequests}
        />
        <SwitchRow
          title="Suggest next prompts"
          detail="After a reply, suggests your next message. Each one is a short request to your title model."
          value={suggestPrompts}
          disabled={!editable}
          onChange={onSuggestPrompts}
        />
      </Group>
      <PickSheet
        open={open === "approvals"}
        title="Approve agent actions"
        value={approvalMode}
        options={approvals}
        onClose={() => setOpen(null)}
        onPick={(next) => {
          setOpen(null);
          onApprovalMode(next);
        }}
      />
      <PickSheet
        open={open === "interfaces"}
        title="Show interfaces"
        value={generativeUi}
        options={interfaces}
        onClose={() => setOpen(null)}
        onPick={(next) => {
          setOpen(null);
          onGenerativeUi(next);
        }}
      />
      <PickSheet
        open={open === "window"}
        title="Compaction window"
        note="Models with less context use their own limit."
        value={compactionWindow}
        options={windows}
        onClose={() => setOpen(null)}
        onPick={(next) => {
          setOpen(null);
          onCompactionWindow(next);
        }}
      />
    </>
  );
}
