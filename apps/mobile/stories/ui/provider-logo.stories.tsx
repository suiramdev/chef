import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { ProviderLogo } from "../../src/ui/provider-logo";

const meta = {
  title: "UI/Provider logo",
  component: ProviderLogo,
  args: { provider: "claude" },
} satisfies Meta<typeof ProviderLogo>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ClaudeCode: Story = {};

export const Codex: Story = { args: { provider: "codex" } };

export const Antigravity: Story = { args: { provider: "antigravity" } };

export const OpenCode: Story = { args: { provider: "opencode" } };

export const Unknown: Story = { args: { provider: "house-model", size: 32 } };
