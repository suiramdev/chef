import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  HeldMessagesView,
  HeldMessageView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/HeldMessagesView";

const meta = {
  title: "Chat transcript/Held messages",
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  component: HeldMessagesView,
  args: {
    count: 1,
    announcement: "",
    children: <HeldMessageView prompt="Run the tests too">Run the tests too</HeldMessageView>,
  },
} satisfies Meta<typeof HeldMessagesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const One: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("region", { name: "1 message waiting for the agent's next step" }),
    ).toBeVisible();
  },
};

export const Two: Story = {
  args: {
    count: 2,
    announcement: "The agent reads your message at its next step.",
    children: (
      <>
        <HeldMessageView prompt="Run the tests too">Run the tests too</HeldMessageView>
        <HeldMessageView prompt="Compare with this">
          Compare with this (2 attachments)
        </HeldMessageView>
      </>
    ),
  },
};

export const Read: Story = {
  args: { count: 0, announcement: "The agent has your messages.", children: null },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("The agent has your messages.");
    await expect(canvas.queryByRole("region", { name: /waiting/ })).not.toBeInTheDocument();
  },
};
