import { Icon, type IconName } from "./icon";

const logoIcons = {
  claude: "brand-claude",
  codex: "brand-openai",
  antigravity: "brand-gemini",
  gemini: "brand-gemini",
} as const satisfies Record<string, IconName>;

const icons: Readonly<Record<string, IconName>> = logoIcons;

export function ProviderLogo({
  provider,
  size = 22,
}: {
  readonly provider: string;
  readonly size?: number;
}) {
  return <Icon icon={icons[provider] ?? "model"} size={size} />;
}
