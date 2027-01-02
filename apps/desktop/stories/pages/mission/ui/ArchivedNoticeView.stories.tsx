import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { ArchivedNoticeView } from "../../../../src/renderer/pages/mission/ui/ArchivedNoticeView";

const meta = {
  title: "Mission/Archived notice",
  component: ArchivedNoticeView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    active: false,
    stopping: false,
    unarchiveDisabled: false,
    onUnarchive: fn(),
    onStop: fn(),
  },
} satisfies Meta<typeof ArchivedNoticeView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Idle: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.queryByRole("button", { name: "Stop agent" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Unarchive" }));
    await expect(args.onUnarchive).toHaveBeenCalledOnce();
  },
};

export const AgentWorking: Story = {
  args: { active: true },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Stop agent" }));
    await expect(args.onStop).toHaveBeenCalledOnce();
  },
};

export const Stopping: Story = {
  args: { active: true, stopping: true, stopReason: "Stopping the agent…" },
  play: async ({ canvas }) => {
    const stop = canvas.getByRole("button", { name: "Stop agent" });

    await expect(stop).toBeDisabled();
    await expect(stop).toHaveAccessibleDescription("Stopping the agent…");
  },
};

export const Disconnected: Story = {
  args: { unarchiveDisabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Unarchive" })).toBeDisabled();
  },
};
