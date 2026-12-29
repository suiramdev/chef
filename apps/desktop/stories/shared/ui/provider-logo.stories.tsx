import type { Meta, StoryObj } from "@storybook/react-vite";

import { ProviderLogo, ProviderMark } from "../../../src/renderer/shared/ui/provider-logo";

const meta = {
  title: "Shared/Provider logo",
  component: ProviderLogo,
  args: { providerId: "anthropic", name: "Anthropic" },
} satisfies Meta<typeof ProviderLogo>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Known: Story = {};

export const Unknown: Story = { args: { providerId: "house-model", name: "House model" } };

export const Mark: Story = { render: () => <ProviderMark providerId="openai" name="OpenAI" /> };

export const UnknownMark: Story = {
  render: () => <ProviderMark providerId="house-model" name="House model" />,
};
