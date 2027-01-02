import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { TextShimmer } from "../components/agentui/components/motion/text-shimmer";

const meta = {
  title: "Agents/Text Shimmer",
  component: TextShimmer,
  args: { children: "Preparing your workspace" },
} satisfies Meta<typeof TextShimmer>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Slow: Story = { args: { duration: 5 } };

export const Heading: Story = {
  args: { as: "h2", className: "text-xl weight-semibold" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Preparing your workspace" })).toBeVisible();
  },
};
