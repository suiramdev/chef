import { Icon, type IconName } from "./icon";

const logoIcons = {
  anthropic: "brand-claude",
  openai: "brand-openai",
  "openai-codex": "brand-openai",
  google: "brand-gemini",
  "google-antigravity": "brand-gemini",
  "github-copilot": "brand-copilot",
  mistral: "brand-mistral",
  openrouter: "brand-openrouter",
  groq: "model",
} as const satisfies Record<string, IconName>;

export function ProviderLogo({
  provider,
  size = 22,
}: {
  readonly provider: string;
  readonly size?: number;
}) {
  const icon = Object.entries(logoIcons).find(([id]) => provider.startsWith(id))?.[1] ?? "model";

  return <Icon icon={icon} size={size} />;
}
