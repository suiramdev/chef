import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  AgentMemoryView,
  DeleteMemoryDialog,
  MemoryDialog,
  MemoryError,
  MemoryFormView,
  MemoryList,
  MemoryLoading,
  MemoryRow,
  NoMemory,
} from "../../../../src/renderer/pages/settings/ui/AgentMemoryView";

const edit = fn();
const retry = fn();
const save = fn();
const closeEditor = fn();
const forget = fn();

const meta = {
  title: "Settings/Agent memory",
  component: AgentMemoryView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    agentName: "Dev",
    onRefresh: fn(),
    children: (
      <MemoryList agentName="Dev">
        <MemoryRow
          title="Release checklist"
          name="release-checklist.md"
          updated="Jul 21, 2025"
          editable
          onEdit={edit}
          onDelete={fn()}
        />
        <MemoryRow
          title="screenshots.md"
          name="screenshots.md"
          updated="Jul 2, 2025"
          editable={false}
          onEdit={fn()}
          onDelete={fn()}
        />
      </MemoryList>
    ),
  },
} satisfies Meta<typeof AgentMemoryView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Memories: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit release-checklist.md" }));
    await expect(edit).toHaveBeenCalledOnce();
    await expect(canvas.getByRole("button", { name: "Edit screenshots.md" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Refresh" }));
    await expect(args.onRefresh).toHaveBeenCalledOnce();
  },
};

export const Empty: Story = { args: { children: <NoMemory agentName="Dev" /> } };

export const Loading: Story = { args: { onRefresh: undefined, children: <MemoryLoading /> } };

export const Failed: Story = {
  args: {
    onRefresh: undefined,
    children: <MemoryError message="The local service didn’t answer." onRetry={retry} />,
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(retry).toHaveBeenCalledOnce();
  },
};

export const Editing: Story = {
  args: {
    dialogs: (
      <MemoryDialog open onClose={closeEditor}>
        <MemoryFormView
          name="release-checklist.md"
          content="Update the changelog before each release."
          pending={false}
          problem={undefined}
          onContentChange={fn()}
          onSubmit={save}
        />
      </MemoryDialog>
    ),
  },
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    await expect(save).toHaveBeenCalledOnce();
    await userEvent.keyboard("{Escape}");
    await expect(closeEditor).toHaveBeenCalledOnce();
  },
};

export const EmptyContent: Story = {
  args: {
    dialogs: (
      <MemoryDialog open onClose={fn()}>
        <MemoryFormView
          name="release-checklist.md"
          content=""
          pending={false}
          problem="Write something, or delete this memory."
          onContentChange={fn()}
          onSubmit={fn()}
        />
      </MemoryDialog>
    ),
  },
};

export const Deleting: Story = {
  args: {
    dialogs: (
      <DeleteMemoryDialog
        open
        agentName="Dev"
        title="Release checklist"
        onClose={fn()}
        onDelete={forget}
      />
    ),
  },
  play: async () => {
    await expect(
      await screen.findByRole("alertdialog", { name: "Delete this memory?" }),
    ).toHaveAccessibleDescription("Dev forgets “Release checklist”. You can’t undo this.");

    await userEvent.click(screen.getByRole("button", { name: "Delete memory" }));
    await expect(forget).toHaveBeenCalledOnce();
  },
};
