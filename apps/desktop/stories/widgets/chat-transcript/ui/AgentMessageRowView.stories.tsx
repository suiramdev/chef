import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  AgentLinkView,
  AgentMessageRowView,
  MissionLinkView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/AgentMessageRowView";

const meta = {
  title: "Chat transcript/Agent message",
  component: AgentMessageRowView,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    sender: "Dev",
    verb: "messaging",
    target: <AgentLinkView name="Scout" agentId="scout" avatar="triangle-ff8a00-round" />,
    reason: "they sent each other too many messages",
  },
} satisfies Meta<typeof AgentMessageRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ToAgent: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Scout" })).toBeVisible();
  },
};

export const ToDeletedAgent: Story = {
  args: { target: <AgentLinkView name="Scout" avatar="triangle-ff8a00-round" /> },
};

export const ToDefaultAgent: Story = { args: { target: <AgentLinkView name="Chef" /> } };

export const ToMission: Story = {
  args: {
    verb: "posting in",
    target: (
      <MissionLinkView
        name="Fix the sidebar"
        missionId="fix-the-sidebar"
        deletedLabel="a mission that was deleted"
      />
    ),
  },
};

export const ToDeletedMission: Story = {
  args: {
    verb: "posting in",
    target: (
      <MissionLinkView
        name={null}
        missionId="fix-the-sidebar"
        deletedLabel="a mission that was deleted"
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("a mission that was deleted")).toBeVisible();
  },
};
