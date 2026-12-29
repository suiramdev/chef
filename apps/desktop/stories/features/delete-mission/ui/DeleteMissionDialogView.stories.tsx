import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { DeleteMissionDialogView } from "../../../../src/renderer/features/delete-mission/ui/DeleteMissionDialogView";

const meta = {
  title: "Missions/Delete dialog",
  component: DeleteMissionDialogView,
  argTypes: { open: { control: false } },
  args: {
    name: "Fix the sidebar scroll",
    worktrees: 0,
    running: false,
    open: true,
    onOpenChange: fn(),
    onDelete: fn(),
  },
} satisfies Meta<typeof DeleteMissionDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Conversations: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Delete permanently" }));
    await expect(args.onDelete).toHaveBeenCalledOnce();
  },
};

export const Worktrees: Story = { args: { worktrees: 2 } };

export const Running: Story = { args: { worktrees: 1, running: true } };
