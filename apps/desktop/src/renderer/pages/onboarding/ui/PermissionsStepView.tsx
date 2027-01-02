import type { ApprovalMode } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { Switch } from "@chef/ui/components/switch";
import { IconNotify } from "@pixilui/icons/react/notify";
import { useId } from "react";

import { SettingsCard, SettingsRow } from "../../../shared/ui/settings-card";

const modes = [
  {
    value: "auto",
    label: "Auto",
    description: "Agents run commands and edit files on their own, except for risky actions.",
  },
  {
    value: "ask",
    label: "Ask",
    description: "Agents wait for your approval before running commands or editing files.",
  },
  {
    value: "yolo",
    label: "YOLO",
    description: "Agents never ask, even for dangerous commands. Use with care.",
  },
] as const;

export function PermissionsStepView({
  mode,
  notifications,
  disabled,
  error,
  onModeChange,
  onNotificationsChange,
}: {
  mode: ApprovalMode;
  notifications: boolean;
  disabled: boolean;
  error?: string;
  onModeChange(mode: ApprovalMode): void;
  onNotificationsChange(enabled: boolean): void;
}) {
  const id = useId();

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <h2 id={`${id}-mode`} className="text-body weight-semibold">
          Commands and file edits
        </h2>
        <RadioGroup
          aria-labelledby={`${id}-mode`}
          value={mode}
          disabled={disabled}
          onValueChange={(next) => {
            const chosen = modes.find(({ value }) => value === next);

            if (chosen) onModeChange(chosen.value);
          }}
        >
          {modes.map(({ value, label, description }) => (
            <label
              key={value}
              htmlFor={`${id}-${value}`}
              className="flex cursor-pointer items-start gap-3 rounded-control border p-3 has-data-checked:border-primary"
            >
              <span className="flex h-5 items-center">
                <RadioGroupItem
                  id={`${id}-${value}`}
                  value={value}
                  aria-labelledby={`${id}-${value}-label`}
                  aria-describedby={`${id}-${value}-help`}
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span id={`${id}-${value}-label`} className="text-body weight-semibold">
                    {label}
                  </span>
                  {value === "auto" && (
                    <Badge variant="secondary" size="sm">
                      Recommended
                    </Badge>
                  )}
                </span>
                <span
                  id={`${id}-${value}-help`}
                  className="block text-caption text-pretty text-muted-foreground"
                >
                  {description}
                </span>
              </span>
            </label>
          ))}
        </RadioGroup>
        {error && (
          <p role="alert" className="text-body text-destructive">
            {error}
          </p>
        )}
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-body weight-semibold">Desktop notifications</h2>
        <SettingsCard>
          <SettingsRow
            icon={<IconNotify />}
            title={<label htmlFor={`${id}-notify`}>Tell me when a mission needs me</label>}
            description="Your computer may ask you to allow it the first time."
          >
            <Switch
              id={`${id}-notify`}
              checked={notifications}
              onCheckedChange={onNotificationsChange}
            />
          </SettingsRow>
        </SettingsCard>
      </section>
    </div>
  );
}
