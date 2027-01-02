import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  HeldAnnouncementView,
  HeldMessageView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/HeldMessagesView";

const meta = {
  title: "Chat transcript/Held messages",
  component: HeldMessageView,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: { children: "Run the tests too" },
} satisfies Meta<typeof HeldMessageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Waiting: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Run the tests too")).toBeVisible();
    await expect(canvas.getByText("Waiting for the agent's next step:")).toBeInTheDocument();
  },
};

export const Read: Story = {
  render: () => <HeldAnnouncementView text="The agent has your messages." />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("The agent has your messages.");
  },
};
