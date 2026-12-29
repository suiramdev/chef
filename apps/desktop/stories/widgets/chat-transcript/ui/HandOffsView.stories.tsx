import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor } from "storybook/test";

import {
  ClockView,
  DelegatedAnswerStepView,
  DelegatedEffortStepView,
  DelegatedRunStepsView,
  DelegatedTaskStepView,
  DelegatedThinkingStepView,
  DelegatedToolStepView,
  DelegationProgressView,
  DelegationRowView,
  DelegationTookView,
  HandOffItemView,
  HandOffsView,
  RunFailureView,
  WorkStatusView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/HandOffsView";

const meta = {
  title: "Chat transcript/Hand-offs",
  component: HandOffsView,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    summary: "Started 2 sub-agents and 1 started mission",
    onOpenActivity: fn(),
    children: (
      <>
        <HandOffItemView>
          <DelegationRowView
            mission="Find where the sidebar keeps its scroll position"
            status="running"
            progress={<DelegationProgressView step="Using Read" clock={<ClockView time="12s" />} />}
            onOpen={fn()}
          />
        </HandOffItemView>
        <HandOffItemView>
          <DelegationRowView
            mission="List the tests"
            status="completed"
            progress={<DelegationTookView took="8s · 12K tokens" />}
            onOpen={fn()}
          />
        </HandOffItemView>
        <HandOffItemView>
          <DelegationRowView mission="Update the icons" status="failed" onOpen={fn()} />
        </HandOffItemView>
      </>
    ),
  },
} satisfies Meta<typeof HandOffsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("button", { name: /List the tests/ })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Open Activity" }));
    await expect(args.onOpenActivity).toHaveBeenCalledOnce();
  },
};

export const Folded: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: args.summary }));
    await waitFor(() =>
      expect(canvas.queryByRole("button", { name: /List the tests/ })).not.toBeInTheDocument(),
    );
  },
};

export const Statuses: Story = {
  render: () => (
    <div className="flex flex-wrap gap-4">
      <WorkStatusView status="running" />
      <WorkStatusView status="awaiting-approval" />
      <WorkStatusView status="completed" />
      <WorkStatusView status="failed" />
      <WorkStatusView status="cancelled" />
    </div>
  ),
};

export const RunInProgress: Story = {
  render: () => (
    <DelegatedRunStepsView>
      <DelegatedTaskStepView title="Task" mission="Find the store" tools="Read, Grep" />
      <DelegatedEffortStepView text="High effort: the search is wide." />
      <DelegatedToolStepView title="Using Read" status="active" calls="4 tool calls" />
      <DelegatedThinkingStepView />
      <DelegatedAnswerStepView text="The store is in the" active />
    </DelegatedRunStepsView>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Answering")).toBeVisible();
  },
};

export const RunFailed: Story = {
  render: () => (
    <DelegatedRunStepsView
      failure={
        <RunFailureView
          message="The model is overloaded."
          label="Delegated mission error details"
          failed
        />
      }
    >
      <DelegatedTaskStepView title="Mission" took="8s" mission="Find the store" tools="Read" />
      <DelegatedToolStepView title="Used Read" status="failed" calls="1 tool call" />
    </DelegatedRunStepsView>
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByText("Error details"));
    await expect(canvas.getByText("The model is overloaded.")).toBeVisible();
  },
};

export const RunStopped: Story = {
  render: () => (
    <DelegatedRunStepsView
      failure={
        <RunFailureView message="You stopped it." label="Sub-agent error details" failed={false} />
      }
    >
      <DelegatedTaskStepView title="Task" took="8s" mission="Find the store" tools="Read" />
      <DelegatedAnswerStepView text="The store is in the sidebar slice." active={false} />
    </DelegatedRunStepsView>
  ),
};
