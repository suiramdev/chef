import type { Meta, StoryObj } from "@storybook/react-vite";

import { ProviderLogo, ProviderMark } from "../../../src/renderer/shared/ui/provider-logo";

const meta = {
  title: "Shared/Provider logo",
  component: ProviderLogo,
  args: { providerId: "claude", name: "Claude Code" },
} satisfies Meta<typeof ProviderLogo>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ClaudeCode: Story = {};

export const Codex: Story = { args: { providerId: "codex", name: "Codex" } };

export const OpenCode: Story = { args: { providerId: "opencode", name: "OpenCode" } };

export const Antigravity: Story = { args: { providerId: "antigravity", name: "Antigravity" } };

export const Unknown: Story = { args: { providerId: "house-model", name: "House model" } };

export const Mark: Story = { render: () => <ProviderMark providerId="codex" name="Codex" /> };

export const UnknownMark: Story = {
  render: () => <ProviderMark providerId="house-model" name="House model" />,
};
