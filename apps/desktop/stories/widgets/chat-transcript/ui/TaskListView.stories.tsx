import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  TaskListView,
  TaskRowView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/TaskListView";

const meta = {
  title: "Chat transcript/Task list",
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  component: TaskListView,
  args: {
    done: 1,
    total: 3,
    children: (
      <>
        <TaskRowView title="Read the sidebar code" status="done" />
        <TaskRowView title="Keep the scroll position" status="in-progress" />
        <TaskRowView title="Run the tests" status="pending" />
      </>
    ),
  },
} satisfies Meta<typeof TaskListView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const InProgress: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "Tasks · 1 of 3" })).toBeVisible();
    await expect(canvas.getAllByRole("listitem")).toHaveLength(3);
  },
};

export const AllDone: Story = {
  args: {
    done: 2,
    total: 2,
    children: (
      <>
        <TaskRowView title="Read the sidebar code" status="done" />
        <TaskRowView title="Keep the scroll position" status="done" />
      </>
    ),
  },
};
