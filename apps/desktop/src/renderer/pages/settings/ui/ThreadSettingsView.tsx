import type { ApprovalMode, CompactionWindow, GenerativeUiMode } from "@chef/domain";
import { Switch } from "@chef/ui/components/switch";
import { IconAiVision } from "@pixilui/icons/react/ai-vision";
import { IconBackgroundRun } from "@pixilui/icons/react/background-run";
import { IconBlocked } from "@pixilui/icons/react/blocked";
import { IconBolt } from "@pixilui/icons/react/bolt";
import { IconChart } from "@pixilui/icons/react/chart";
import { IconCoffee } from "@pixilui/icons/react/coffee";
import { IconCompactContext } from "@pixilui/icons/react/compact-context";
import { IconEnhance } from "@pixilui/icons/react/enhance";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconPlug } from "@pixilui/icons/react/plug";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconQuestion } from "@pixilui/icons/react/question";
import { IconRaiseHand } from "@pixilui/icons/react/raise-hand";

import { SettingsRow, SettingsSection, SettingsCard, SettingsChoice } from "./SettingsLayout";

const approvals = [
  {
    value: "ask",
    label: "Ask",
    icon: IconRaiseHand,
    description: "Agents wait for your approval before running commands or editing files.",
  },
  {
    value: "auto",
    label: "Auto",
    icon: IconGuardrail,
    description: "Agents run commands and edit files without asking, except for risky actions.",
  },
  {
    value: "yolo",
    label: "YOLO",
    icon: IconBolt,
    description: "Agents never ask for permission, even for dangerous commands. Use with care.",
  },
] as const;

const interfaces = [
  {
    value: "off",
    label: "Off",
    icon: IconBlocked,
    description: "Agents reply in text only and can't show interfaces.",
  },
  {
    value: "when-asked",
    label: "When asked",
    icon: IconQuestion,
    description:
      "Agents show charts, forms and other interfaces only when you ask to see something.",
  },
  {
    value: "auto",
    label: "Auto",
    icon: IconAiVision,
    description:
      "Agents also show an interface on their own when it says more than text, such as a trend in data or a choice to make.",
  },
] as const;

const compactionWindows = [
  {
    value: "200k",
    label: "200k",
  },
  {
    value: "400k",
    label: "400k",
  },
  {
    value: "model-max",
    label: "Model maximum",
  },
] as const;

export function ThreadSettingsView({
  approvalMode,
  interfaceMode,
  compactionWindow,
  backgroundCompaction,
  watchPullRequests,
  suggestPrompts,
  keepAwake,
  keepAwakeOnBattery,
  keepAwakeUnavailable,
  error,
  announcement,
  onApprovalModeChange,
  onInterfaceModeChange,
  onCompactionWindowChange,
  onBackgroundCompactionChange,
  onWatchPullRequestsChange,
  onSuggestPromptsChange,
  onKeepAwakeChange,
  onKeepAwakeOnBatteryChange,
}: {
  approvalMode: ApprovalMode;
  interfaceMode: GenerativeUiMode;
  compactionWindow: CompactionWindow;
  backgroundCompaction: boolean;
  watchPullRequests: boolean;
  suggestPrompts: boolean;
  keepAwake: boolean;
  keepAwakeOnBattery: boolean;
  keepAwakeUnavailable: string | undefined;
  error: string | undefined;
  announcement: string;
  onApprovalModeChange(mode: ApprovalMode): void;
  onInterfaceModeChange(mode: GenerativeUiMode): void;
  onCompactionWindowChange(window: CompactionWindow): void;
  onBackgroundCompactionChange(on: boolean): void;
  onWatchPullRequestsChange(on: boolean): void;
  onSuggestPromptsChange(on: boolean): void;
  onKeepAwakeChange(on: boolean): void;
  onKeepAwakeOnBatteryChange(on: boolean): void;
}) {
  return (
    <>
      <SettingsSection
        title="Permissions"
        description="How much agents can do without asking you first."
      >
        <SettingsCard>
          <SettingsRow
            icon={<IconGuardrail />}
            title="Approve agent actions"
            description={approvals.find((item) => item.value === approvalMode)?.description}
          >
            <SettingsChoice
              label="Approve agent actions"
              value={approvalMode}
              options={approvals}
              onChoose={onApprovalModeChange}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection
        title="Interfaces"
        description="Whether agents can answer with charts, tables, forms and other interactive interfaces."
      >
        <SettingsCard>
          <SettingsRow
            icon={<IconChart />}
            title="Show interfaces"
            description={interfaces.find((item) => item.value === interfaceMode)?.description}
          >
            <SettingsChoice
              label="Show interfaces"
              value={interfaceMode}
              options={interfaces}
              onChoose={onInterfaceModeChange}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection
        title="Context"
        description="When Chef summarizes earlier messages to free up an agent's context."
      >
        <SettingsCard>
          <SettingsRow
            icon={<IconCompactContext />}
            title="Compaction window"
            description="How many tokens a conversation can hold before Chef compacts it. A smaller window keeps long conversations faster and cheaper. Models with less context use their own limit."
          >
            <SettingsChoice
              label="Compaction window"
              value={compactionWindow}
              options={compactionWindows}
              onChoose={onCompactionWindowChange}
            />
          </SettingsRow>
          <SettingsRow
            icon={<IconBackgroundRun />}
            title="Background compaction"
            description="When an agent finishes with over 80% of the window used, Chef compacts right away, so your next message is less likely to wait for it."
          >
            <Switch
              aria-label="Background compaction"
              checked={backgroundCompaction}
              onCheckedChange={onBackgroundCompactionChange}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection
        title="Pull requests"
        description="Whether Chef keeps an eye on the GitHub pull requests of your missions."
      >
        <SettingsCard>
          <SettingsRow
            icon={<IconPullRequest />}
            title="Watch pull requests"
            description="Every 2 minutes, Chef checks each mission's open pull request and wakes its agent when a check fails, a reviewer leaves comments or the branch conflicts. Each mission can override this."
          >
            <Switch
              aria-label="Watch pull requests"
              checked={watchPullRequests}
              onCheckedChange={onWatchPullRequestsChange}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Composer" description="How Chef helps you write your next message.">
        <SettingsCard>
          <SettingsRow
            icon={<IconEnhance />}
            title="Suggest next prompts"
            description="After an agent replies, Chef suggests your next message in the empty composer. Press Tab to use it. Each suggestion is a short request to your title model."
          >
            <Switch
              aria-label="Suggest next prompts"
              checked={suggestPrompts}
              onCheckedChange={onSuggestPromptsChange}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection
        title="Power"
        description="Whether the computer that runs this server can sleep while agents work."
      >
        <SettingsCard>
          <SettingsRow
            icon={<IconCoffee />}
            title="Keep the computer awake while agents work"
            description={
              keepAwakeUnavailable ??
              "The computer doesn't sleep from inactivity until every agent is done or waits for you. The screen can still turn off, and closing the lid can still put the computer to sleep."
            }
          >
            <Switch
              aria-label="Keep the computer awake while agents work"
              checked={keepAwake}
              disabled={keepAwakeUnavailable !== undefined}
              onCheckedChange={onKeepAwakeChange}
            />
          </SettingsRow>
          {keepAwake && (
            <SettingsRow
              icon={<IconPlug />}
              title="Only when plugged in"
              description="On battery, the computer sleeps as usual, even while agents work."
            >
              <Switch
                aria-label="Only when plugged in"
                checked={!keepAwakeOnBattery}
                onCheckedChange={(pluggedInOnly) => onKeepAwakeOnBatteryChange(!pluggedInOnly)}
              />
            </SettingsRow>
          )}
        </SettingsCard>
      </SettingsSection>
      {error && (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
