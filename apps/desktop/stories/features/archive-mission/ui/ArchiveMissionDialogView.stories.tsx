import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { ArchiveMissionDialogView } from "../../../../src/renderer/features/archive-mission/ui/ArchiveMissionDialogView";

const meta = {
  title: "Missions/Archive dialog",
  component: ArchiveMissionDialogView,
  argTypes: { open: { control: false } },
  args: {
    name: "Fix the sidebar scroll",
    worktrees: "none",
    active: false,
    pending: false,
    open: true,
    onOpenChange: fn(),
    onArchive: fn(),
  },
} satisfies Meta<typeof ArchiveMissionDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Mission: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Archive" }));
    await expect(args.onArchive).toHaveBeenCalledOnce();
  },
};

export const Worktree: Story = { args: { worktrees: "one" } };

export const StillWorking: Story = { args: { worktrees: "several", active: true } };

export const Archiving: Story = {
  args: { pending: true },
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Cancel" })).toBeDisabled();
  },
};
