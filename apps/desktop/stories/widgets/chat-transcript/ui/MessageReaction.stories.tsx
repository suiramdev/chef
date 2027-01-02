import { Reactions } from "@chef/ui/components/reactions";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { MessageReaction } from "../../../../src/renderer/widgets/chat-transcript/ui/MessageReaction";
import { MessageBubble } from "../../../../src/renderer/widgets/chat-transcript/ui/thread-transcript";

const meta = {
  title: "Chat transcript/Message reaction",
  component: MessageReaction,
  args: { emoji: "👍", onRemove: fn() },
  render: (args) => (
    <div className="flex w-xl flex-col items-start gap-1 pt-16">
      <MessageBubble from="assistant">Shall I open the pull request?</MessageBubble>
      <Reactions>
        <MessageReaction {...args} />
      </Reactions>
    </div>
  ),
} satisfies Meta<typeof MessageReaction>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Taken: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Thumbs up. Take back this reaction" }),
    );

    await expect(args.onRemove).toHaveBeenCalledOnce();
  },
};

export const Waiting: Story = {
  args: { waiting: true },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("button", { name: /waiting for the agent's next step/ }),
    ).toBeVisible();
  },
};

export const JustPicked: Story = { args: { emoji: "🎉", picked: true } };

export const OnYourMessage: Story = {
  render: (args) => (
    <div className="flex w-xl flex-col items-end gap-1">
      <MessageBubble from="user">Then ship it.</MessageBubble>
      <Reactions align="end">
        <MessageReaction {...args} emoji="🚀" />
        <MessageReaction {...args} emoji="🎉" />
      </Reactions>
    </div>
  ),
};
