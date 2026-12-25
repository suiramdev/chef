import { fallbacksOf } from "@chef/client-runtime/model-accounts";
import type { AgentAccountSettings, ModelFallbacks } from "@chef/domain";
import { Switch } from "@chef/ui/components/switch";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { SettingsCard, SettingsRow, SettingsSection } from "./SettingsLayout";

const policies = [
  {
    key: "switchAccounts",
    title: "Switch to the next account",
    description:
      "Same model, next account from the same provider. When off, Chef goes straight to the next model.",
  },
  {
    key: "switchModels",
    title: "Then switch to the next model",
    description:
      "Once every account for a model is used up. When off, the conversation pauses until a quota resets.",
  },
  {
    key: "billedLast",
    title: "Keep accounts billed per use for last",
    description:
      "Chef uses up your plans on every model first, then asks before it spends on an API key.",
  },
] as const;

export function QuotaPolicy({ settings }: { settings: AgentAccountSettings }) {
  const fallbacks = fallbacksOf(settings);

  const save = (change: Partial<ModelFallbacks>) =>
    void desktop
      .request({
        type: "set-agent-account-fallbacks",
        agentAccountId: settings.agentAccountId,
        fallbacks: { ...fallbacks, ...change },
      })
      .catch((cause: unknown) => toast.error(userMessage(cause)));

  return (
    <SettingsSection title="When a quota runs out">
      <SettingsCard>
        {policies.map(({ key, title, description }) => (
          <SettingsRow key={key} title={title} description={description}>
            <Switch
              aria-label={title}
              checked={fallbacks[key]}
              onCheckedChange={(checked) => save({ [key]: checked })}
            />
          </SettingsRow>
        ))}
      </SettingsCard>
    </SettingsSection>
  );
}
