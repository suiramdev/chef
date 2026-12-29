import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  DeleteArchivedMissionsView,
  DeleteFormView,
} from "../../../../src/renderer/pages/settings/ui/DeleteArchivedMissionsView";

const remove = fn();

const meta = {
  title: "Settings/Delete archived missions",
  component: DeleteArchivedMissionsView,
  args: {
    open: true,
    pending: false,
    onOpenChange: fn(),
    children: (
      <DeleteFormView
        selected={3}
        count={2}
        running={1}
        worktrees={1}
        pending={false}
        error={undefined}
        onDelete={remove}
      />
    ),
  },
} satisfies Meta<typeof DeleteArchivedMissionsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Question: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Delete 2 missions" }));
    await expect(remove).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(args.onOpenChange).toHaveBeenCalledWith(false);
  },
};

export const Closed: Story = {
  args: { open: false },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Delete" }));
    await expect(args.onOpenChange).toHaveBeenCalledWith(true);
  },
};

export const StillRunning: Story = {
  args: {
    children: (
      <DeleteFormView
        selected={1}
        count={0}
        running={1}
        worktrees={0}
        pending={false}
        error={undefined}
        onDelete={fn()}
      />
    ),
  },
};

export const Deleting: Story = {
  args: {
    pending: true,
    children: (
      <DeleteFormView
        selected={1}
        count={1}
        running={0}
        worktrees={0}
        pending
        error={undefined}
        onDelete={fn()}
      />
    ),
  },
  play: async ({ args }) => {
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");
    await expect(args.onOpenChange).not.toHaveBeenCalled();
  },
};

export const Failed: Story = {
  args: {
    children: (
      <DeleteFormView
        selected={1}
        count={1}
        running={0}
        worktrees={0}
        pending={false}
        error="The local service didn’t answer."
        onDelete={fn()}
      />
    ),
  },
};
