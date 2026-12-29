import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  AgentLearnedErrorView,
  AgentLearnedLoadingView,
  AgentLearnedRowView,
  AgentLearnedUndoView,
  ChangeDiffView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/AgentLearnedRowView";

const meta = {
  title: "Chat transcript/Agent learned",
  component: AgentLearnedRowView,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    kind: "memory",
    label: "Updated its memory",
    summary: "The sidebar keeps its scroll position",
    undone: false,
    open: false,
    onOpenChange: fn(),
    children: null,
  },
} satisfies Meta<typeof AgentLearnedRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Folded: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Updated its memory/ }));
    await expect(args.onOpenChange).toHaveBeenCalled();
  },
};

export const Loading: Story = {
  args: { open: true, children: <AgentLearnedLoadingView /> },
};

export const Failed: Story = {
  args: {
    kind: "rule",
    label: "Changed its instructions",
    open: true,
    children: <AgentLearnedErrorView message="Chef can't reach the server." onRetry={fn()} />,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Chef can't reach the server.");
  },
};

export const Changed: Story = {
  args: {
    open: true,
    children: (
      <>
        <ChangeDiffView
          name="memory/memory.md"
          before="Tests run with bun."
          after={"Tests run with bun.\nThe sidebar keeps its scroll position."}
        />
        <AgentLearnedUndoView undoing={false} onUndo={fn()} />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Undo" })).toBeEnabled();
  },
};

export const Undoing: Story = {
  args: {
    kind: "skill",
    label: "Learned a skill",
    summary: "release",
    open: true,
    children: (
      <>
        <ChangeDiffView name="skills/release/SKILL.md" before={null} after="Write the notes." />
        <AgentLearnedUndoView undoing onUndo={fn()} />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /Undo/ })).toBeDisabled();
  },
};

export const Undone: Story = {
  args: {
    undone: true,
    open: true,
    children: (
      <ChangeDiffView name="memory/sidebar.md" before="The sidebar scrolls." after={null} />
    ),
  },
};
