import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  AgentMemoryView,
  MemoryEditorView,
  MemoryFilesView,
  MemoryFileView,
  MemoryStatusView,
} from "../../../../../../src/screens/env/environmentId/agent/botId/memory-view";

const open = fn();
const save = fn();
const remove = fn();

const meta = {
  title: "Screens/Agent/Memory",
  component: AgentMemoryView,
  args: {
    agent: "Bug Fixer",
    onRefresh: fn(),
    children: (
      <MemoryFilesView>
        <MemoryFileView name="tests.md" text="Run the tests with bun, not npm." onOpen={open} />
        <MemoryFileView name="history.md" text={null} onOpen={fn()} />
      </MemoryFilesView>
    ),
  },
} satisfies Meta<typeof AgentMemoryView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Files: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /tests.md/ }));
    await expect(open).toHaveBeenCalled();
    await expect(canvas.queryByRole("button", { name: /history.md/ })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Refresh" }));
    await expect(args.onRefresh).toHaveBeenCalled();
  },
};

export const Empty: Story = {
  args: { children: <MemoryStatusView state="empty" onRetry={fn()} /> },
};

export const Loading: Story = {
  args: { refreshing: true, children: <MemoryStatusView state="loading" onRetry={fn()} /> },
};

export const Failed: Story = {
  args: {
    children: <MemoryStatusView state="failed" error="Studio didn’t answer." onRetry={fn()} />,
  },
};

export const Editing: Story = {
  args: {
    editor: (
      <MemoryEditorView
        open
        name="tests.md"
        text="Run the tests with bun."
        editable
        onText={fn()}
        onSave={save}
        onDelete={remove}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    await expect(save).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await expect(remove).toHaveBeenCalled();
  },
};

export const Reading: Story = {
  args: {
    editor: (
      <MemoryEditorView
        open
        name="tests.md"
        text="Run the tests with bun."
        editable={false}
        onText={fn()}
        onSave={fn()}
        onDelete={fn()}
        onClose={fn()}
      />
    ),
  },
};
