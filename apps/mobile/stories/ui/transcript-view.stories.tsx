import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { AvatarView } from "../../src/ui/avatar-view";
import { Markdown } from "../../src/ui/markdown";
import { Txt } from "../../src/ui/text";
import {
  EmptyTranscriptView,
  ExchangedMessageView,
  ExchangeView,
  HandOffRowView,
  HandOffsView,
  LearnedView,
  MarkerView,
  MessageView,
  NoTextView,
  ReportRowView,
  RunStateView,
  TasksView,
  TaskView,
  TranscriptBlockView,
  TranscriptStatusView,
} from "../../src/ui/transcript-view";

const openMission = fn();
const openReport = fn();
const retry = fn();

const meta = {
  title: "UI/Transcript",
  component: MessageView,
  args: {
    label: "Agent: The scaling test passes now.",
    onHold: fn(),
    children: <Markdown text="The scaling test **passes** now." />,
  },
} satisfies Meta<typeof MessageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const AgentMessage: Story = {};

export const MyMessage: Story = {
  args: { mine: true, label: "You: Fix it", children: <Txt>Fix the scaling test</Txt> },
};

export const TeammateMessage: Story = {
  args: { mine: true, person: "Sam", steered: true, children: <Txt>Check fractions too</Txt> },
};

export const NamedAgent: Story = {
  args: { agent: "Bug Fixer", avatar: <AvatarView avatar="chef" size={20} /> },
};

export const Found: Story = { args: { found: true } };

export const WaitingForText: Story = { args: { children: <NoTextView live /> } };

export const NoText: Story = { args: { children: <NoTextView /> } };

export const Conversation: Story = {
  render: () => (
    <>
      <TranscriptBlockView>
        <MessageView mine label="You: Fix the scaling test" onHold={fn()}>
          <Txt>Fix the scaling test</Txt>
        </MessageView>
      </TranscriptBlockView>
      <TranscriptBlockView>
        <MessageView label="Agent: Done" onHold={fn()}>
          <Txt>Done</Txt>
        </MessageView>
      </TranscriptBlockView>
    </>
  ),
};

export const Markers: Story = {
  render: () => (
    <>
      <MarkerView icon="info">Chef restarted the agent.</MarkerView>
      <MarkerView icon="warning" tone="removed">
        The branch is behind main.
      </MarkerView>
      <MarkerView icon="pull-request" onPress={fn()}>
        A review came in. Bug Fixer is on it.
      </MarkerView>
      <LearnedView label="Remembered" summary="Use bun to run the tests" onPress={fn()} />
      <LearnedView skill label="New skill" summary="Release notes" undone />
    </>
  ),
};

export const HandOffs: Story = {
  render: () => (
    <HandOffsView>
      <HandOffRowView
        icon="git-fork"
        title="Check the parser"
        status="running"
        onPress={openMission}
      />
      <HandOffRowView icon="handoff" title="Write the notes" status="completed" onPress={fn()} />
      <HandOffRowView icon="git-fork" title="Deleted mission" disabled onPress={fn()} />
    </HandOffsView>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Check the parser/ }));
    await expect(openMission).toHaveBeenCalled();
  },
};

export const RunStates: Story = {
  render: () => (
    <>
      <RunStateView status="preparing" />
      <RunStateView status="awaiting-approval" />
      <RunStateView status="failed" />
      <RunStateView status="cancelled" />
    </>
  ),
};

export const Exchange: Story = {
  render: () => (
    <ExchangeView summary="Bug Fixer and Release Notes exchanged 2 messages">
      <ExchangedMessageView
        avatar={<AvatarView avatar="chef" size={18} />}
        from="Bug Fixer"
        to="Release Notes"
        text="The fix is merged."
      />
      <ReportRowView name="Write the notes" kind="done" onPress={openReport} />
      <ReportRowView name="Publish" kind="failed" onPress={fn()} />
      <ReportRowView name="Pick a title" kind="waiting" onPress={fn()} />
    </ExchangeView>
  ),
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByText("The fix is merged.")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: /exchanged 2 messages/ }));
    await expect(canvas.getByText("The fix is merged.")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: /Write the notes/ }));
    await expect(openReport).toHaveBeenCalled();
  },
};

export const Tasks: Story = {
  render: () => (
    <TasksView done={1} total={3}>
      <TaskView title="Read the test" status="done" />
      <TaskView title="Fix the parser" status="in-progress" />
      <TaskView title="Open a pull request" status="pending" />
    </TasksView>
  ),
};

export const Preparing: Story = {
  render: () => <TranscriptStatusView status="preparing" onRetry={fn()} />,
};

export const Failed: Story = {
  render: () => (
    <TranscriptStatusView
      status="failed"
      statusMessage="The model stopped answering."
      onRetry={fn()}
    />
  ),
};

export const Interrupted: Story = {
  render: () => <TranscriptStatusView status="interrupted" onRetry={fn()} />,
};

export const NotLoaded: Story = {
  render: () => (
    <EmptyTranscriptView>
      <TranscriptStatusView error="The computer didn’t answer." onRetry={retry} />
    </EmptyTranscriptView>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(retry).toHaveBeenCalled();
  },
};
