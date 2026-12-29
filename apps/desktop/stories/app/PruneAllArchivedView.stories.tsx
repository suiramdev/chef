import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  PruneAllArchivedView,
  PruneAllConfirmationView,
} from "../../src/renderer/app/PruneAllArchivedView";

const meta = {
  title: "App/Prune all archived",
  component: PruneAllArchivedView,
  subcomponents: { PruneAllConfirmationView },
  decorators: [
    (Story) => (
      <div className="relative h-12 w-64">
        <Story />
      </div>
    ),
  ],
  args: {
    available: true,
    open: true,
    onOpen: fn(),
    onOpenChange: fn(),
    children: (
      <PruneAllConfirmationView
        deletable={4}
        worktrees={0}
        running={0}
        pending={false}
        onPrune={fn()}
      />
    ),
  },
} satisfies Meta<typeof PruneAllArchivedView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {
  args: { open: false },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Prune all archived missions" }));
    await expect(args.onOpen).toHaveBeenCalledOnce();
  },
};

export const Confirm: Story = {
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Prune all" })).toBeEnabled();
  },
};

export const WorktreesAndRunning: Story = {
  args: {
    children: (
      <PruneAllConfirmationView
        deletable={3}
        worktrees={2}
        running={1}
        pending={false}
        onPrune={fn()}
      />
    ),
  },
};

export const AllRunning: Story = {
  args: {
    children: (
      <PruneAllConfirmationView
        deletable={0}
        worktrees={0}
        running={2}
        pending={false}
        onPrune={fn()}
      />
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Prune all" })).toBeDisabled();
  },
};

export const Pruning: Story = {
  args: {
    children: (
      <PruneAllConfirmationView deletable={4} worktrees={0} running={0} pending onPrune={fn()} />
    ),
  },
};
