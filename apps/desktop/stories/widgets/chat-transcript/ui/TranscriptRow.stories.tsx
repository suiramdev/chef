import type { Meta, StoryObj } from "@storybook/react-vite";

import { TranscriptRow } from "../../../../src/renderer/widgets/chat-transcript/ui/TranscriptRow";

const meta = {
  title: "Chat transcript/Transcript row",
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  component: TranscriptRow,
  args: {
    indent: "bubble",
    children: <p className="text-sm">Chef read the release notes.</p>,
  },
} satisfies Meta<typeof TranscriptRow>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Bubble: Story = {};

export const Avatar: Story = { args: { indent: "avatar" } };

export const AvatarEdge: Story = { args: { indent: "avatar", align: "edge" } };
