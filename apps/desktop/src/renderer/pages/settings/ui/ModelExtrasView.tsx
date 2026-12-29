import { effortLabels } from "@chef/client-runtime/agent-models";
import { plural } from "@chef/client-runtime/plural";
import type { EffortLevel } from "@chef/domain";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import {
  SettingsCard,
  SettingsRow,
  SettingsRowChevron,
  SettingsSection,
  settingsLinkRow,
} from "./SettingsLayout";

export function ModelExtrasView({
  titleId,
  titleModel,
  explorationId,
  explorationModel,
  ceilings,
  ceiling,
  loading,
  models,
  shown,
  favorites,
  onCeilingChange,
}: {
  titleId: string;
  titleModel: ReactNode;
  explorationId: string;
  explorationModel: ReactNode;
  ceilings: ReadonlyArray<EffortLevel>;
  ceiling: EffortLevel | null;
  loading: boolean;
  models: number;
  shown: number;
  favorites: number;
  onCeilingChange(ceiling: EffortLevel): void;
}) {
  return (
    <SettingsSection title="More">
      <SettingsCard>
        <SettingsRow
          title={<span id={titleId}>Title model</span>}
          description="Names new conversations in the background."
        >
          {titleModel}
        </SettingsRow>
        <SettingsRow
          title={<span id={explorationId}>Exploration model</span>}
          description="Runs the sub-agents that only read. A faster model can answer sooner and use less of your plan."
        >
          {explorationModel}
        </SettingsRow>
        {ceiling !== null && (
          <SettingsRow title="Auto effort limit" description="The highest effort Auto can pick.">
            <Select
              items={ceilings.map((level) => ({ value: level, label: effortLabels[level] }))}
              value={ceiling}
              onValueChange={(value) => {
                const next = ceilings.find((level) => level === value);

                if (next && next !== ceiling) onCeilingChange(next);
              }}
            >
              <SelectTrigger aria-label="Auto effort limit" className="w-56 max-w-1/2 shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ceilings.map((level) => (
                  <SelectItem key={level} value={level}>
                    {effortLabels[level]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsRow>
        )}
        <Link to="/settings/models/available" className={settingsLinkRow}>
          <SettingsRow
            title="Models in the picker"
            description={
              loading
                ? "Loading models…"
                : `${shown} of ${plural(models, "model")} shown, ${plural(favorites, "favorite")}`
            }
          >
            <SettingsRowChevron />
          </SettingsRow>
        </Link>
      </SettingsCard>
    </SettingsSection>
  );
}
