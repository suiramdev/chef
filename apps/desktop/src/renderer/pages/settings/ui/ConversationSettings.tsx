import { IconArrowCornerDownRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowCornerDownRight";
import { IconBubbleText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBubbleText";
import { IconListBullets } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconListBullets";
import type { ConversationSettings as Settings, PromptDelivery } from "@chef/domain";
import { Toggle } from "@chef/ui/components/toggle";
import { useRef, useState } from "react";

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

export function ConversationSettings({ settings }: { settings: Settings }) {
  const [error, setError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const saving = useRef(false);
  const selected = deliveries.find((item) => item.value === settings.busyDelivery)!;

  async function choose(busyDelivery: PromptDelivery) {
    if (saving.current || busyDelivery === settings.busyDelivery) return;
    saving.current = true;
    setError(undefined);

    try {
      await desktop.request({
        type: "set-conversation-settings",
        settings: { ...settings, busyDelivery },
      });

      setAnnouncement(
        busyDelivery === "queue"
          ? "Messages sent while the agent works are queued."
          : "Messages sent while the agent works steer it.",
      );
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      saving.current = false;
    }
  }

  return (
    <SettingsSection title="Conversation">
      <div className={settingsCard}>
        <SettingsRow
          icon={<IconBubbleText />}
          title="While the agent is working"
          description={selected.description}
        >
          <div
            role="group"
            aria-label="While the agent is working"
            className="flex shrink-0 gap-0.5 rounded-lg border bg-background p-0.5"
          >
            {deliveries.map(({ value, label, icon: Icon }) => (
              <Toggle
                key={value}
                size="sm"
                pressed={settings.busyDelivery === value}
                onPressedChange={() => void choose(value)}
              >
                <Icon aria-hidden="true" />
                {label}
              </Toggle>
            ))}
          </div>
        </SettingsRow>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </SettingsSection>
  );
}
