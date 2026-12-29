import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  PruneArchivedMissionsView,
  PruneFormView,
} from "../../../../src/renderer/pages/settings/ui/PruneArchivedMissionsView";

const prune = fn();

const meta = {
  title: "Settings/Prune archived missions",
  component: PruneArchivedMissionsView,
  args: {
    open: true,
    onOpenChange: fn(),
    children: (
      <PruneFormView
        hours="24"
        valid
        total={9}
        count={4}
        running={1}
        worktrees={2}
        pending={false}
        error={undefined}
        onHoursChange={fn()}
        onPrune={prune}
      />
    ),
  },
} satisfies Meta<typeof PruneArchivedMissionsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Question: Story = {
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Prune 4 missions" }));
    await expect(prune).toHaveBeenCalledOnce();
  },
};

export const Closed: Story = {
  args: { open: false },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Prune" }));
    await expect(args.onOpenChange).toHaveBeenCalled();
  },
};

export const NothingToPrune: Story = {
  args: {
    children: (
      <PruneFormView
        hours="720"
        valid
        total={9}
        count={0}
        running={0}
        worktrees={0}
        pending={false}
        error={undefined}
        onHoursChange={fn()}
        onPrune={fn()}
      />
    ),
  },
};

export const InvalidHours: Story = {
  args: {
    children: (
      <PruneFormView
        hours=""
        valid={false}
        total={9}
        count={0}
        running={0}
        worktrees={0}
        pending={false}
        error={undefined}
        onHoursChange={fn()}
        onPrune={fn()}
      />
    ),
  },
};

export const Failed: Story = {
  args: {
    children: (
      <PruneFormView
        hours="24"
        valid
        total={9}
        count={4}
        running={0}
        worktrees={0}
        pending={false}
        error="The local service didn’t answer."
        onHoursChange={fn()}
        onPrune={fn()}
      />
    ),
  },
};
