import {
  threadApprovalMode,
  threadBackgroundCompaction,
  threadCompactionWindow,
  threadGenerativeUi,
  threadKeepAwake,
  threadKeepAwakeOnBattery,
  threadSuggestPrompts,
  threadWatchPullRequests,
  type ApprovalMode,
  type CompactionWindow,
  type GenerativeUiMode,
  type ThreadSettings as Settings,
} from "@chef/domain";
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
import { useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { SettingsRow, SettingsSection, SettingsCard, SettingsChoice } from "./SettingsLayout";

const approvals = [
  {
    value: "ask",
    label: "Ask",
    icon: IconRaiseHand,
    description: "Agents wait for your approval before running commands or editing files.",
    announcement: "Agents now ask before acting.",
  },
  {
    value: "auto",
    label: "Auto",
    icon: IconGuardrail,
    description: "Agents run commands and edit files without asking, except for risky actions.",
    announcement: "Agents now act without asking for approval.",
  },
  {
    value: "yolo",
    label: "YOLO",
    icon: IconBolt,
    description: "Agents never ask for permission, even for dangerous commands. Use with care.",
    announcement: "Agents now act without ever asking for permission.",
  },
] as const;

const interfaces = [
  {
    value: "off",
    label: "Off",
    icon: IconBlocked,
    description: "Agents reply in text only and can't show interfaces.",
    announcement: "Agents no longer show interfaces.",
  },
  {
    value: "when-asked",
    label: "When asked",
    icon: IconQuestion,
    description:
      "Agents show charts, forms and other interfaces only when you ask to see something.",
    announcement: "Agents now show interfaces only when you ask.",
  },
  {
    value: "auto",
    label: "Auto",
    icon: IconAiVision,
    description:
      "Agents also show an interface on their own when it says more than text, such as a trend in data or a choice to make.",
    announcement: "Agents now show interfaces when they help.",
  },
] as const;

const compactionWindows = [
  {
    value: "200k",
    label: "200k",
    announcement: "Conversations now compact within 200k tokens.",
  },
  {
    value: "400k",
    label: "400k",
    announcement: "Conversations now compact within 400k tokens.",
  },
  {
    value: "model-max",
    label: "Model maximum",
    announcement: "Conversations now use each model's whole context.",
  },
] as const;

export function ThreadSettings({
  settings,
  keepAwakeUnavailable,
}: {
  settings: Settings;
  keepAwakeUnavailable?: string;
}) {
  const [error, setError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const saving = useRef(false);
  const approvalMode = threadApprovalMode(settings);
  const approval = approvals.find((item) => item.value === approvalMode)!;
  const interfaceMode = threadGenerativeUi(settings);
  const generativeUi = interfaces.find((item) => item.value === interfaceMode)!;
  const compactionWindow = threadCompactionWindow(settings);
  const watchPullRequests = threadWatchPullRequests(settings);
  const keepAwake = keepAwakeUnavailable === undefined && threadKeepAwake(settings);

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

    void save(
      { ...settings, approvalMode: next },
      approvals.find((item) => item.value === next)!.announcement,
    );
  }

  function chooseInterfaces(next: GenerativeUiMode) {
    if (next === interfaceMode) return;

    void save(
      { ...settings, generativeUi: next },
      interfaces.find((item) => item.value === next)!.announcement,
    );
  }

  function chooseCompactionWindow(next: CompactionWindow) {
    if (next === compactionWindow) return;

    void save(
      { ...settings, compactionWindow: next },
      compactionWindows.find((item) => item.value === next)!.announcement,
    );
  }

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
            description={approval.description}
          >
            <SettingsChoice
              label="Approve agent actions"
              value={approvalMode}
              options={approvals}
              onChoose={chooseApproval}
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
            description={generativeUi.description}
          >
            <SettingsChoice
              label="Show interfaces"
              value={interfaceMode}
              options={interfaces}
              onChoose={chooseInterfaces}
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
              onChoose={chooseCompactionWindow}
            />
          </SettingsRow>
          <SettingsRow
            icon={<IconBackgroundRun />}
            title="Background compaction"
            description="When an agent finishes with over 80% of the window used, Chef compacts right away, so your next message is less likely to wait for it."
          >
            <Switch
              aria-label="Background compaction"
              checked={threadBackgroundCompaction(settings)}
              onCheckedChange={(backgroundCompaction) =>
                void save(
                  { ...settings, backgroundCompaction },
                  backgroundCompaction
                    ? "Chef now compacts conversations in the background."
                    : "Chef no longer compacts conversations in the background.",
                )
              }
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
              onCheckedChange={(watch) =>
                void save(
                  { ...settings, watchPullRequests: watch },
                  watch
                    ? "Chef now watches the pull requests of your missions."
                    : "Chef no longer watches pull requests, except in missions that override it.",
                )
              }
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
              checked={threadSuggestPrompts(settings)}
              onCheckedChange={(suggestPrompts) =>
                void save(
                  { ...settings, suggestPrompts },
                  suggestPrompts
                    ? "Chef now suggests your next prompts."
                    : "Chef no longer suggests your next prompts.",
                )
              }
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
              onCheckedChange={(next) =>
                void save(
                  { ...settings, keepAwake: next },
                  next
                    ? "Chef now keeps the computer awake while agents work."
                    : "Chef no longer keeps the computer awake.",
                )
              }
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
                checked={!threadKeepAwakeOnBattery(settings)}
                onCheckedChange={(pluggedInOnly) =>
                  void save(
                    { ...settings, keepAwakeOnBattery: !pluggedInOnly },
                    pluggedInOnly
                      ? "Chef now keeps the computer awake only when it is plugged in."
                      : "Chef now keeps the computer awake on battery too.",
                  )
                }
              />
            </SettingsRow>
          )}
        </SettingsCard>
      </SettingsSection>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
