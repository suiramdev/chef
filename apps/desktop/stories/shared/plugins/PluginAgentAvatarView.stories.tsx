import type { Meta, StoryObj } from "@storybook/react-vite";

import { PluginAgentAvatarView } from "../../../src/renderer/shared/plugins/PluginAgentAvatarView";

const meta = {
  title: "Plug-ins/Agent avatar",
  component: PluginAgentAvatarView,
  args: { avatar: "triangle-ff8a00-round", className: "inline-block size-6 shrink-0" },
} satisfies Meta<typeof PluginAgentAvatarView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Inline: Story = {};

export const Large: Story = { args: { className: "inline-block size-16 shrink-0" } };
