import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  ArchiveProjectDialogView,
  DeleteProjectDialogView,
  ProjectMenuView,
} from "../../../../src/renderer/pages/settings/ui/ProjectActionsView";

const remove = fn();
const archive = fn();

const meta = {
  title: "Settings/Project actions",
  component: ProjectMenuView,
  args: {
    name: "Chef",
    archived: false,
    onRestore: fn(),
    onArchive: fn(),
    onDelete: fn(),
  },
} satisfies Meta<typeof ProjectMenuView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Menu: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions for Chef" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Archive project" }));
    await expect(args.onArchive).toHaveBeenCalledOnce();
  },
};

export const ArchivedMenu: Story = {
  args: { archived: true },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions for Chef" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Restore project" }));
    await expect(args.onRestore).toHaveBeenCalledOnce();
  },
};

export const Archive: Story = {
  render: () => (
    <ArchiveProjectDialogView
      name="Chef"
      open
      pending={false}
      onOpenChange={fn()}
      onArchive={archive}
    />
  ),
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Archive" }));
    await expect(archive).toHaveBeenCalledOnce();
  },
};

export const Archiving: Story = {
  render: () => (
    <ArchiveProjectDialogView name="Chef" open pending onOpenChange={fn()} onArchive={fn()} />
  ),
};

export const Delete: Story = {
  render: () => (
    <DeleteProjectDialogView
      name="Chef"
      open
      missions={4}
      worktrees={2}
      running={false}
      pending={false}
      error={undefined}
      onOpenChange={fn()}
      onDelete={remove}
    />
  ),
  play: async () => {
    const button = await screen.findByRole("button", { name: "Delete project" });

    await expect(button).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox", { name: "Type “Chef” to confirm" }), "Chef");
    await userEvent.click(button);
    await expect(remove).toHaveBeenCalledOnce();
  },
};

export const DeleteWhileRunning: Story = {
  render: () => (
    <DeleteProjectDialogView
      name="Chef"
      open
      missions={1}
      worktrees={0}
      running
      pending={false}
      error={undefined}
      onOpenChange={fn()}
      onDelete={fn()}
    />
  ),
};

export const DeleteFailed: Story = {
  render: () => (
    <DeleteProjectDialogView
      name="Chef"
      open
      missions={0}
      worktrees={0}
      running={false}
      pending={false}
      error="The local service didn’t answer."
      onOpenChange={fn()}
      onDelete={fn()}
    />
  ),
};
