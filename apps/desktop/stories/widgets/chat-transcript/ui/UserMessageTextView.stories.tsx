import type { Meta, StoryObj } from "@storybook/react-vite";

import { UserMessageTextView } from "../../../../src/renderer/widgets/chat-transcript/ui/UserMessageTextView";

const meta = {
  title: "Chat transcript/User message text",
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
  component: UserMessageTextView,
  args: { children: "Keep the sidebar where it was.\nThen open a pull request." },
} satisfies Meta<typeof UserMessageTextView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TwoLines: Story = {};

export const LongWord: Story = {
  args: { children: "https://github.com/suiramdev/chef/".padEnd(160, "documentation/") },
};
