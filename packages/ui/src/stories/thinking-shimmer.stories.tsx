import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

const meta = {
  title: "Agents/Thinking Shimmer",
  component: ThinkingShimmer,
} satisfies Meta<typeof ThinkingShimmer>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Thinking…")).toBeVisible();
  },
};

export const CustomMessage: Story = { args: { children: "Reading the project…" } };
