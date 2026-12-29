import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  AgentMentionView,
  SentMentionView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/SentMentionView";

const meta = {
  title: "Chat transcript/Sent mention",
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  component: SentMentionView,
  args: { kind: "file", label: "@Sidebar.tsx", title: "Sidebar.tsx" },
} satisfies Meta<typeof SentMentionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const File: Story = {
  args: { description: "apps/desktop/src/Sidebar.tsx" },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Sidebar.tsx")).toBeVisible();
  },
};

export const Folder: Story = { args: { kind: "folder", label: "@widgets", title: "widgets" } };

export const Skill: Story = { args: { kind: "skill", label: "@animate", title: "animate" } };

export const Mission: Story = {
  args: { kind: "mission", label: "@Fix the sidebar", title: "Fix the sidebar" },
};

export const PullRequest: Story = {
  args: { kind: "pull-request", label: "#412", title: "Keep the sidebar where it was" },
};

export const Agent: Story = {
  render: () => (
    <AgentMentionView name="Dev" avatar="triangle-ff8a00-round" description="Writes the code" />
  ),
};

export const DeletedAgent: Story = {
  render: () => (
    <AgentMentionView name="Scout" avatar="triangle-ff8a00-round" description="Deleted agent" />
  ),
};

export const DefaultAgent: Story = { render: () => <AgentMentionView name="Chef" /> };
