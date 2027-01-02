import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { ActivityLogView } from "../../../../src/renderer/widgets/chat-transcript/ui/ActivityLogView";
import {
  FinishedLabelView,
  LoggedThinkingView,
  ThoughtView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/AgentTracesView";
import { ChefNoticeView } from "../../../../src/renderer/widgets/chat-transcript/ui/ChatTranscriptView";

const meta = {
  title: "Chat transcript/Activity log",
  component: ActivityLogView,
  decorators: [
    (Story) => (
      <div className="w-90 p-3">
        <Story />
      </div>
    ),
  ],
  args: {
    children: (
      <>
        <LoggedThinkingView
          outcome="completed"
          title={<FinishedLabelView outcome="completed" took="12s" />}
        >
          <ThoughtView text="The sidebar loses its place." />
        </LoggedThinkingView>
        <ChefNoticeView text="Chef made the conversation shorter to fit the model." />
      </>
    ),
  },
} satisfies Meta<typeof ActivityLogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "Agent work" })).toBeVisible();
  },
};
