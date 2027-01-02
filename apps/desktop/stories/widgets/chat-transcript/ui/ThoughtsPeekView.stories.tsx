import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, userEvent, waitFor } from "storybook/test";

import {
  FinishedLabelView,
  ThoughtView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/AgentTracesView";
import {
  AnswerThoughtsView,
  ThoughtsTimeView,
  TypingBubbleView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/ThoughtsPeekView";

const thoughts = (
  <>
    <ThoughtsTimeView>
      <FinishedLabelView outcome="completed" took="12s" />
    </ThoughtsTimeView>
    <ThoughtView text="The sidebar loses its place when a mission opens." />
  </>
);

const meta = {
  title: "Chat transcript/Typing bubble",
  component: TypingBubbleView,
  decorators: [
    (Story) => (
      <div className="flex h-60 w-xl flex-col items-start justify-end">
        <Story />
      </div>
    ),
  ],
  args: { working: "Chef is working: Run command", children: thoughts },
} satisfies Meta<typeof TypingBubbleView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typing: Story = {
  play: async ({ canvas }) => {
    await expect(screen.queryByText(/The sidebar loses its place/)).not.toBeInTheDocument();
    await userEvent.hover(canvas.getByRole("button", { name: /^Chef is working: Run command/ }));
    await expect(await screen.findByRole("dialog", { name: "Agent thoughts" })).toHaveTextContent(
      "The sidebar loses its place",
    );
  },
};

export const Keyboard: Story = {
  play: async () => {
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await expect(await screen.findByRole("dialog", { name: "Agent thoughts" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Agent thoughts" })).not.toBeInTheDocument(),
    );
  },
};

export const GettingStarted: Story = { args: { children: undefined } };

export const Answer: Story = {
  render: () => <AnswerThoughtsView>{thoughts}</AnswerThoughtsView>,
};
