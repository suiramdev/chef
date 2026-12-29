import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { AgentAvatar, AgentAvatarBadge } from "../../../src/renderer/shared/ui/agent-avatar";

const meta = {
  title: "Shared/Agent avatar",
  component: AgentAvatar,
  args: { avatar: "chef" },
} satisfies Meta<typeof AgentAvatar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Large: Story = { args: { large: true, className: "size-24 shrink-0" } };

export const Custom: Story = {
  args: { avatar: "triangle-ff8a00-round", className: "size-24 shrink-0", label: "Dev" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("img", { name: "Dev" })).toBeVisible();
  },
};

export const Badge: Story = {
  render: () => <AgentAvatarBadge avatar="chef" className="size-12" />,
};

export const Working: Story = {
  render: () => <AgentAvatarBadge avatar="chef" mood="working" large className="size-24" />,
};

export const Idle: Story = {
  render: () => <AgentAvatarBadge avatar="chef" mood="idle" large className="size-24" />,
};
