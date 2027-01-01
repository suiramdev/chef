import { autoEffortLabel, effortLabels } from "@chef/client-runtime/agent-models";
import type { ApprovalMode, EffortLevel } from "@chef/domain";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconEnhance } from "@pixilui/icons/react/enhance";
import { IconGitBranch } from "@pixilui/icons/react/git-branch";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import type { ReactNode } from "react";

import { SettingsCard, SettingsRow, SettingsSection } from "./SettingsLayout";

export type MissionPlace = "worktree" | "checkout";

const DEFAULT = "default";

const approvalLabels: Record<ApprovalMode, string> = { ask: "Ask", auto: "Auto", yolo: "YOLO" };

const placeLabels: Record<MissionPlace, string> = {
  worktree: "New worktree",
  checkout: "Existing checkout",
};

const approvalModes = ["ask", "auto", "yolo"] as const;
const places = ["worktree", "checkout"] as const;

function DefaultSelect<Value extends string>({
  label,
  value,
  options,
  labels,
  fallback,
  disabled,
  onValueChange,
}: {
  label: string;
  value: Value | null;
  options: ReadonlyArray<Value>;
  labels: Readonly<Record<Value, string>>;
  fallback: string;
  disabled: boolean;
  onValueChange(value: Value | null): void;
}) {
  const items = [
    { value: DEFAULT, label: `Use default (${fallback})` },
    ...options.map((option) => ({ value: option, label: labels[option] })),
    ...(value !== null && !options.includes(value) ? [{ value, label: labels[value] }] : []),
  ];

  return (
    <Select
      items={items}
      value={value ?? DEFAULT}
      disabled={disabled}
      onValueChange={(chosen) => {
        const next = options.find((option) => option === chosen) ?? null;

        if (next !== value && (next !== null || chosen === DEFAULT)) onValueChange(next);
      }}
    >
      <SelectTrigger aria-label={label} className="w-56 max-w-1/2 shrink-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function NewMissionSettingsView({
  modelId,
  model,
  modelProblem,
  effort,
  efforts,
  effortHint,
  approvalMode,
  generalApprovalMode,
  place,
  disabled,
  onEffortChange,
  onApprovalModeChange,
  onPlaceChange,
}: {
  modelId: string;
  model: ReactNode;
  modelProblem: string | undefined;
  effort: EffortLevel | "auto" | null;
  efforts: ReadonlyArray<EffortLevel | "auto">;
  effortHint: string;
  approvalMode: ApprovalMode | null;
  generalApprovalMode: ApprovalMode;
  place: MissionPlace | null;
  disabled: boolean;
  onEffortChange(effort: EffortLevel | "auto" | null): void;
  onApprovalModeChange(mode: ApprovalMode | null): void;
  onPlaceChange(place: MissionPlace | null): void;
}) {
  return (
    <SettingsSection
      title="New missions"
      description="What missions in this project start with. Missions already started don't change."
    >
      <SettingsCard>
        <SettingsRow
          icon={<IconAiBrain />}
          title={<span id={modelId}>Model</span>}
          description={
            modelProblem ? (
              <span role="alert" className="text-destructive">
                {modelProblem}
              </span>
            ) : (
              "You can still choose another one for each mission."
            )
          }
        >
          <div className="flex w-64 max-w-1/2 shrink-0 justify-end">{model}</div>
        </SettingsRow>
        <SettingsRow icon={<IconEnhance />} title="Effort" description={effortHint}>
          <DefaultSelect
            label="Effort"
            value={effort}
            options={efforts}
            labels={{ ...effortLabels, auto: autoEffortLabel }}
            fallback="Model default"
            disabled={disabled || efforts.length === 0}
            onValueChange={onEffortChange}
          />
        </SettingsRow>
        <SettingsRow
          icon={<IconGuardrail />}
          title="Approve agent actions"
          description="The default follows Settings → Behavior. Agents set to always ask still ask."
        >
          <DefaultSelect
            label="Approve agent actions"
            value={approvalMode}
            options={approvalModes}
            labels={approvalLabels}
            fallback={approvalLabels[generalApprovalMode]}
            disabled={disabled}
            onValueChange={onApprovalModeChange}
          />
        </SettingsRow>
        <SettingsRow
          icon={<IconGitBranch />}
          title="Workspace"
          description="Where agents change files: a separate worktree, or your own checkout."
        >
          <DefaultSelect
            label="Workspace"
            value={place}
            options={places}
            labels={placeLabels}
            fallback={placeLabels.worktree}
            disabled={disabled}
            onValueChange={onPlaceChange}
          />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}
