import { effortLabels, providerDefault, visibleModels } from "@chef/client-runtime/agent-models";
import { plural } from "@chef/client-runtime/plural";
import {
  defaultAutoEffortCeiling,
  effortLevelOrder,
  type AgentAccountModels,
  type AgentAccountSettings,
  type EffortLevel,
} from "@chef/domain";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { toast } from "sonner";

import { ModelSelector } from "../../../features/select-model";
import { desktop, userMessage } from "../../../shared/api";
import {
  SettingsCard,
  SettingsRow,
  SettingsRowChevron,
  SettingsSection,
  settingsLinkRow,
} from "./SettingsLayout";

export function ModelExtras({
  settings,
  catalog,
}: {
  settings: AgentAccountSettings;
  catalog: AgentAccountModels | undefined;
}) {
  const id = useId();
  const { agentAccountId } = settings;
  const models = visibleModels(catalog, settings.models);
  const first = providerDefault(catalog, settings, models);
  const levels = first.model?.effortLevels ?? [];
  const ceilings: ReadonlyArray<EffortLevel> = (
    levels.length > 0 ? levels : effortLevelOrder
  ).filter((level) => level !== "off" && level !== "minimal");

  const configured = settings.autoEffortCeiling ?? defaultAutoEffortCeiling;
  const ceiling = ceilings.includes(configured) ? configured : (ceilings.at(-1) ?? configured);
  const shown = models.filter((model) => model.enabled).length;
  const favorites = models.filter((model) => model.favorite).length;

  const save = (command: Parameters<typeof desktop.request>[0]) =>
    void desktop
      .request(command)
      .catch((cause: unknown) => toast.error(`Couldn't save the change. ${userMessage(cause)}`));

  return (
    <SettingsSection title="More">
      <SettingsCard>
        <SettingsRow
          title={<span id={`${id}-title`}>Title model</span>}
          description="Names new conversations in the background."
        >
          <ModelSelector
            value={{ agentAccountId, model: settings.titleModel }}
            onValueChange={({ model }) => {
              if (model !== settings.titleModel)
                save({ type: "set-agent-account-title-model", agentAccountId, model });
            }}
            defaultOption={{ label: "Same as first model", name: first.model?.name }}
            placeholder="Select model"
            triggerProps={{
              id: `${id}-title-model`,
              "aria-labelledby": `${id}-title ${id}-title-model`,
            }}
          />
        </SettingsRow>
        {catalog?.hasClassifier && (
          <SettingsRow title="Auto effort limit" description="The highest effort Auto can pick.">
            <Select
              items={ceilings.map((level) => ({ value: level, label: effortLabels[level] }))}
              value={ceiling}
              onValueChange={(value) => {
                const next = ceilings.find((level) => level === value);

                if (next && next !== ceiling)
                  save({
                    type: "set-agent-account-auto-effort-ceiling",
                    agentAccountId,
                    ceiling: next,
                  });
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
              catalog
                ? `${shown} of ${plural(models.length, "model")} shown, ${plural(favorites, "favorite")}`
                : "Loading models…"
            }
          >
            <SettingsRowChevron />
          </SettingsRow>
        </Link>
      </SettingsCard>
    </SettingsSection>
  );
}
