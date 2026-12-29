import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { AgentAvatar } from "../../../../src/renderer/shared/ui/agent-avatar";
import {
  Message,
  MessageBubble,
} from "../../../../src/renderer/widgets/chat-transcript/ui/thread-transcript";

const meta = {
  title: "Chat transcript/Message",
  component: Message,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    from: "assistant",
    label: "Chef",
    children: <p className="text-sm">The sidebar keeps its scroll position now.</p>,
  },
} satisfies Meta<typeof Message>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Assistant: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("article", { name: "Chef message" })).toBeVisible();
  },
};

export const User: Story = {
  args: {
    from: "user",
    label: "You",
    children: <p className="text-sm">Keep the sidebar where it was.</p>,
  },
};

export const WithAuthor: Story = {
  args: {
    label: "Dev",
    author: {
      name: "Dev",
      avatar: <AgentAvatar avatar="triangle-ff8a00-round" className="size-5.5" />,
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Dev")).toBeVisible();
  },
};

export const Continued: Story = {
  args: {
    label: "Dev",
    author: {
      name: "Dev",
      avatar: <AgentAvatar avatar="triangle-ff8a00-round" className="size-5.5" />,
      continued: true,
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText("Dev")).not.toBeInTheDocument();
  },
};

export const Thinking: Story = {
  args: {
    children: undefined,
    thinking: (answer) => (
      <MessageBubble from="assistant" wide>
        <p className="text-sm text-muted-foreground">Reading the sidebar code</p>
        {answer}
      </MessageBubble>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("article", { name: "Chef thinking" })).toBeVisible();
  },
};
