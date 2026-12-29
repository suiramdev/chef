import { Switch } from "@chef/ui/components/switch";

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

export type QuotaPolicyKey = (typeof policies)[number]["key"];

export function QuotaPolicyView({
  onChange,
  ...enabled
}: Record<QuotaPolicyKey, boolean> & {
  onChange(policy: QuotaPolicyKey, enabled: boolean): void;
}) {
  return (
    <SettingsSection title="When a quota runs out">
      <SettingsCard>
        {policies.map(({ key, title, description }) => (
          <SettingsRow key={key} title={title} description={description}>
            <Switch
              aria-label={title}
              checked={enabled[key]}
              onCheckedChange={(checked) => onChange(key, checked)}
            />
          </SettingsRow>
        ))}
      </SettingsCard>
    </SettingsSection>
  );
}
