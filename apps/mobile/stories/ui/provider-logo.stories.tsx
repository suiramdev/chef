import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { ProviderLogo } from "../../src/ui/provider-logo";

const meta = {
  title: "UI/Provider logo",
  component: ProviderLogo,
  args: { provider: "anthropic" },
} satisfies Meta<typeof ProviderLogo>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Anthropic: Story = {};

export const OpenAI: Story = { args: { provider: "openai-codex" } };

export const Google: Story = { args: { provider: "google" } };

export const Copilot: Story = { args: { provider: "github-copilot" } };

export const Mistral: Story = { args: { provider: "mistral" } };

export const OpenRouter: Story = { args: { provider: "openrouter" } };

export const Unknown: Story = { args: { provider: "ollama", size: 32 } };
