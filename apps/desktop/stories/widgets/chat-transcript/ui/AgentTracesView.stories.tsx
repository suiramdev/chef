import { AgentTraceSteps } from "@chef/ui/components/agent-trace";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor } from "storybook/test";

import {
  AgentNameView,
  CommandDetailsView,
  DelegationDetailsView,
  EarlierStepsView,
  EffortDetailsView,
  FinishedLabelView,
  MessageDetailsView,
  MessageRecipientView,
  NarrationView,
  SecondsView,
  StepGroupView,
  ThinkingBubbleView,
  ThinkingLabelView,
  ThoughtView,
  ToolDetailsView,
  TraceStepView,
  WaitingLabelView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/AgentTracesView";

const meta = {
  title: "Chat transcript/Thinking",
  component: ThinkingBubbleView,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    open: false,
    onOpenChange: fn(),
    label: "Agent activity",
    outcome: "working",
    title: <ThinkingLabelView seconds={<SecondsView time="12s" />} />,
    steps: (
      <>
        <EarlierStepsView label="3 earlier steps" onShow={fn()} />
        <ThoughtView text="The sidebar loses its place when a mission opens." />
        <StepGroupView
          kind="command"
          waiting={false}
          title="Run command"
          summary="bun test"
          failed={1}
          live
        >
          <AgentTraceSteps>
            <TraceStepView kind="command" status="active" title="Run command" summary="bun test">
              <CommandDetailsView command="bun test" output="No output yet" />
            </TraceStepView>
          </AgentTraceSteps>
        </StepGroupView>
      </>
    ),
    hasSteps: true,
    working: "Chef is working: Run command",
  },
} satisfies Meta<typeof ThinkingBubbleView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Working: Story = {
  play: async ({ args, canvas }) => {
    const activity = canvas.getByRole("region", { name: "Agent activity" });

    await expect(activity).toHaveAttribute("aria-busy", "true");
    await expect(canvas.getByRole("status")).toHaveTextContent("Chef is working: Run command");
    await userEvent.click(canvas.getByRole("button", { name: /Thinking/ }));
    await expect(args.onOpenChange).toHaveBeenCalled();
  },
};

export const WorkingOpen: Story = {
  args: { open: true },
  play: async ({ canvas }) => {
    await waitFor(async () =>
      expect(await canvas.findByRole("button", { name: "3 earlier steps" })).toBeVisible(),
    );

    await expect(canvas.getByText("1 failed")).toBeVisible();
  },
};

export const WaitingForApproval: Story = {
  args: { outcome: "waiting", title: <WaitingLabelView /> },
};

export const Answered: Story = {
  args: {
    outcome: "completed",
    title: <FinishedLabelView outcome="completed" took="1m 4s" />,
    children: <p className="text-sm">The sidebar keeps its scroll position now.</p>,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Thought for 1m 4s" })).toBeVisible();
  },
};

export const Failed: Story = {
  args: { outcome: "failed", title: <FinishedLabelView outcome="failed" took="8s" /> },
};

export const Interrupted: Story = {
  args: { outcome: "interrupted", title: <FinishedLabelView outcome="interrupted" took="8s" /> },
};

export const Stopped: Story = {
  args: { outcome: "stopped", title: <FinishedLabelView outcome="stopped" took="8s" /> },
};

export const EveryStep: Story = {
  args: {
    open: true,
    outcome: "completed",
    title: <FinishedLabelView outcome="completed" took="1m 4s" />,
    steps: (
      <AgentTraceSteps>
        <TraceStepView kind="thought" status="complete" title="Thought">
          <ThoughtView text="The sidebar loses its place." />
        </TraceStepView>
        <TraceStepView kind="narration" status="complete" title="Wrote notes">
          <NarrationView text="The position lives in **one** store." />
        </TraceStepView>
        <TraceStepView kind="effort" status="complete" title="Changed effort">
          <EffortDetailsView
            level="High"
            previous="Low"
            reason="The bug is harder than it looks."
          />
        </TraceStepView>
        <TraceStepView kind="message" status="complete" title="Messaged Scout" summary="A question">
          <MessageDetailsView
            recipient={
              <MessageRecipientView ask>
                <AgentNameView name="Scout" avatar="triangle-ff8a00-round" />
              </MessageRecipientView>
            }
            message="Where is the store?"
            result="In the sidebar slice."
            failed={false}
          />
        </TraceStepView>
        <TraceStepView kind="tool" status="failed" title="Use forecast" meta="Failed">
          <ToolDetailsView toolName="forecast" input="Paris" output="The service is offline." />
        </TraceStepView>
        <TraceStepView kind="edit" status="waiting" title="Edit file" summary="Sidebar.tsx">
          <ToolDetailsView toolName="Edit" input="Sidebar.tsx" output="No output yet" />
        </TraceStepView>
        <TraceStepView kind="subagent" status="complete" title="Sub-agent" meta="12s">
          <DelegationDetailsView onOpenActivity={fn()}>
            <ThoughtView text="Find the store." />
          </DelegationDetailsView>
        </TraceStepView>
      </AgentTraceSteps>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /Messaged Scout/ }));
    await waitFor(async () =>
      expect(await canvas.findByText("Asked for an answer.")).toBeVisible(),
    );

    await userEvent.click(canvas.getByRole("button", { name: /Sub-agent/ }));
    await waitFor(async () =>
      expect(await canvas.findByRole("button", { name: "Open in Activity" })).toBeVisible(),
    );
  },
};
