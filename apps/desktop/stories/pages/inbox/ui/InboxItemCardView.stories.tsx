import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  InboxFailureView,
  InboxItemCardView,
  InboxLoadingView,
  InboxUnavailableView,
} from "../../../../src/renderer/pages/inbox/ui/InboxItemCardView";
import {
  ApprovalQuestionView,
  ApprovalRequestView,
  QuestionChoiceView,
  QuestionOptionView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/ApprovalRequestView";

const answer = fn();
const retry = fn();

const meta = {
  title: "Inbox/Item",
  component: InboxItemCardView,
  subcomponents: { InboxFailureView, InboxLoadingView, InboxUnavailableView },
  decorators: [
    (Story) => (
      <div className="w-2xl max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    avatar: "chef",
    name: "Dev",
    place: "Fix the login race",
    chat: false,
    waiting: true,
    since: "2026-01-01T11:58:00.000Z",
    now: Date.parse("2026-01-01T12:00:00.000Z"),
    title: "Which fix should I ship for the login race?",
    onOpen: fn(),
    onSkip: fn(),
    children: (
      <ApprovalRequestView
        approvalId="fix"
        kind="question"
        title="The agent has a question"
        input="{}"
        answering
        bare
        onAllow={fn()}
        onDeny={fn()}
      >
        <ApprovalQuestionView
          question="Which fix should I ship for the login race?"
          titled
          busy={false}
          otherAnswer=""
          onOtherAnswerChange={fn()}
        >
          <QuestionChoiceView
            question="Which fix should I ship for the login race?"
            value="Lock the refresh token"
            disabled={false}
            onValueChange={answer}
          >
            <QuestionOptionView
              id="lock"
              label="Lock the refresh token"
              description="One request refreshes, the others wait."
              multiple={false}
              checked
              disabled={false}
              shortcut="1"
              onCheckedChange={fn()}
            />
            <QuestionOptionView
              id="retry"
              label="Retry once after a 401"
              description="Smaller change, but two refreshes can still overlap."
              multiple={false}
              checked={false}
              disabled={false}
              shortcut="2"
              onCheckedChange={fn()}
            />
          </QuestionChoiceView>
        </ApprovalQuestionView>
      </ApprovalRequestView>
    ),
  },
} satisfies Meta<typeof InboxItemCardView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Question: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText(/waiting 2m/)).toBeVisible();
    await userEvent.type(canvas.getByRole("textbox", { name: "Other answer" }), "2");
    await expect(answer).not.toHaveBeenCalled();
    canvas.getByRole("heading", { name: args.title }).focus();
    await userEvent.keyboard("2");
    await expect(answer).toHaveBeenCalledWith("Retry once after a 401");
    await userEvent.click(canvas.getByRole("button", { name: "Skip" }));
    await expect(args.onSkip).toHaveBeenCalledOnce();
  },
};

export const Failed: Story = {
  args: {
    waiting: false,
    title: "Dev couldn’t finish",
    onMarkRead: fn(),
    children: <InboxFailureView message="The model returned an error: rate limit reached." />,
  },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText(/2m ago/)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Mark as read" }));
    await expect(args.onMarkRead).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Open mission" }));
    await expect(args.onOpen).toHaveBeenCalledOnce();
  },
};

export const NoAgent: Story = {
  args: { avatar: null, name: null, title: "Wants to run a command" },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByText("Fix the login race")).toBeVisible();
    await expect(canvas.getByText("Waiting 2m")).toBeVisible();
    await expect(canvasElement.querySelector("[data-slot=agent-avatar]")).toBeNull();
  },
};

export const Chat: Story = {
  args: { chat: true, title: "Dev is waiting for you", children: <InboxLoadingView /> },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Open chat" })).toBeVisible();
    await expect(canvas.getByText(/in your chat/)).toBeVisible();
  },
};

export const Unavailable: Story = {
  args: {
    onSkip: undefined,
    children: <InboxUnavailableView message="Connection lost." onRetry={retry} />,
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(retry).toHaveBeenCalledOnce();
    await expect(canvas.queryByRole("button", { name: "Skip" })).not.toBeInTheDocument();
  },
};
