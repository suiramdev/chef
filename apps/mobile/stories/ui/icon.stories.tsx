import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { Icon } from "../../src/ui/icon";

const meta = {
  title: "UI/Icon",
  component: Icon,
  args: { icon: "search" },
} satisfies Meta<typeof Icon>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Solid: Story = { args: { icon: "brand-claude" } };

export const Large: Story = { args: { icon: "warning", size: 48, tone: "removed" } };

export const CustomColor: Story = { args: { icon: "knowledge", color: "royalblue" } };
