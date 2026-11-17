import { IconArrowCornerDownRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowCornerDownRight";
import { IconBubbleQuestion } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBubbleQuestion";
import { IconBubbleText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBubbleText";
import { IconChart3 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChart3";
import { IconCircleBanSign } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleBanSign";
import { IconEyeSparkle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconEyeSparkle";
import { IconHand5Finger } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconHand5Finger";
import { IconListBullets } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconListBullets";
import { IconShield } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconShield";
import { IconShieldCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconShieldCheck";
import { IconZap } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconZap";
import {
  threadApprovalMode,
  threadGenerativeUi,
  type ApprovalMode,
  type GenerativeUiMode,
  type PromptDelivery,
  type ThreadSettings as Settings,
} from "@chef/domain";
import { Toggle } from "@chef/ui/components/toggle";
import { type ComponentType, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";

const deliveries = [
  {
    value: "queue",
    label: "Queue",
    icon: IconListBullets,
    description: "Queue sends your message as the next turn once the agent finishes.",
  },
  {
    value: "steer",
    label: "Steer",
    icon: IconArrowCornerDownRight,
    description:
      "Steer hands your message to the agent right away, when it can take messages mid-response.",
  },
] as const;

const approvals = [
  {
    value: "ask",
    label: "Ask",
    icon: IconHand5Finger,
    description: "Agents wait for your approval before running commands or editing files.",
    announcement: "Agents now ask before acting.",
  },
  {
    value: "auto",
    label: "Auto",
    icon: IconShieldCheck,
    description: "Agents run commands and edit files without asking, except for risky actions.",
    announcement: "Agents now act without asking for approval.",
  },
  {
    value: "yolo",
    label: "YOLO",
    icon: IconZap,
    description: "Agents never ask for permission, even for dangerous commands. Use with care.",
    announcement: "Agents now act without ever asking for permission.",
  },
] as const;

const interfaces = [
  {
    value: "off",
    label: "Off",
    icon: IconCircleBanSign,
    description: "Agents reply in text only and can't show interfaces.",
    announcement: "Agents no longer show interfaces.",
  },
  {
    value: "when-asked",
    label: "When asked",
    icon: IconBubbleQuestion,
    description:
      "Agents show charts, forms and other interfaces only when you ask to see something.",
    announcement: "Agents now show interfaces only when you ask.",
  },
  {
    value: "auto",
    label: "Auto",
    icon: IconEyeSparkle,
    description:
      "Agents also show an interface on their own when it says more than text, such as a trend in data or a choice to make.",
    announcement: "Agents now show interfaces when they help.",
  },
] as const;

function ToggleGroup<Value extends string>({
  label,
  value,
  options,
  onChoose,
}: {
  label: string;
  value: Value;
  options: ReadonlyArray<{
    value: Value;
    label: string;
    icon: ComponentType<{ "aria-hidden"?: boolean | "true" }>;
  }>;
  onChoose(next: Value): void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex shrink-0 gap-0.5 rounded-lg border bg-background p-0.5"
    >
      {options.map(({ value: option, label: text, icon: Icon }) => (
        <Toggle
          key={option}
          size="sm"
          pressed={value === option}
          onPressedChange={() => onChoose(option)}
        >
          <Icon aria-hidden="true" />
          {text}
        </Toggle>
      ))}
    </div>
  );
}

export function ThreadSettings({ settings }: { settings: Settings }) {
  const [error, setError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const saving = useRef(false);
  const approvalMode = threadApprovalMode(settings);
  const delivery = deliveries.find((item) => item.value === settings.busyDelivery)!;
  const approval = approvals.find((item) => item.value === approvalMode)!;
  const interfaceMode = threadGenerativeUi(settings);
  const generativeUi = interfaces.find((item) => item.value === interfaceMode)!;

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

  function chooseDelivery(busyDelivery: PromptDelivery) {
    if (busyDelivery === settings.busyDelivery) return;

    void save(
      { ...settings, busyDelivery },
      busyDelivery === "queue"
        ? "Messages sent while the agent works are queued."
        : "Messages sent while the agent works steer it.",
    );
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

  return (
    <>
      <SettingsSection
        title="Permissions"
        description="How much agents can do without asking you first."
      >
        <div className={settingsCard}>
          <SettingsRow
            icon={<IconShield />}
            title="Approve agent actions"
            description={approval.description}
          >
            <ToggleGroup
              label="Approve agent actions"
              value={approvalMode}
              options={approvals}
              onChoose={chooseApproval}
            />
          </SettingsRow>
        </div>
      </SettingsSection>
      <SettingsSection
        title="Messages"
        description="What happens when you send a message before the agent is done."
      >
        <div className={settingsCard}>
          <SettingsRow
            icon={<IconBubbleText />}
            title="While the agent is working"
            description={delivery.description}
          >
            <ToggleGroup
              label="While the agent is working"
              value={settings.busyDelivery}
              options={deliveries}
              onChoose={chooseDelivery}
            />
          </SettingsRow>
        </div>
      </SettingsSection>
      <SettingsSection
        title="Interfaces"
        description="Whether agents can answer with charts, tables, forms and other interactive interfaces."
      >
        <div className={settingsCard}>
          <SettingsRow
            icon={<IconChart3 />}
            title="Show interfaces"
            description={generativeUi.description}
          >
            <ToggleGroup
              label="Show interfaces"
              value={interfaceMode}
              options={interfaces}
              onChoose={chooseInterfaces}
            />
          </SettingsRow>
        </div>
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
