import type { Meta, StoryObj } from "@storybook/react-vite";

import { PlatformIcon } from "../src/components/PlatformIcon";

const meta = {
  title: "Platform icon",
  component: PlatformIcon,
  args: { platform: "macos" },
} satisfies Meta<typeof PlatformIcon>;

export default meta;

type Story = StoryObj<typeof meta>;

export const MacOS: Story = {};

export const Windows: Story = { args: { platform: "windows" } };

export const Linux: Story = { args: { platform: "linux" } };
