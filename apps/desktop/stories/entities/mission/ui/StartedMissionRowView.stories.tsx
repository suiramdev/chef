import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  StartedMissionRowView,
  DeletedMissionRowView,
} from "../../../../src/renderer/entities/mission/ui/StartedMissionRowView";

const meta = {
  title: "Entities/Started mission row",
  component: StartedMissionRowView,
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
  args: {
    missionId: "sidebar-scroll",
    name: "Fix the sidebar scroll",
    status: "In progress",
    ownerAvatar: "triangle-ff8a00-round",
    ownerLabel: "Dev owns this mission",
  },
} satisfies Meta<typeof StartedMissionRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Working: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Fix the sidebar scroll" })).toHaveAttribute(
      "href",
      "/missions/sidebar-scroll",
    );

    await expect(canvas.getByRole("img", { name: "Dev owns this mission" })).toBeVisible();
  },
};

export const Completed: Story = { args: { status: "Completed" } };

export const NoOwner: Story = { args: { ownerAvatar: undefined, ownerLabel: undefined } };

export const LongName: Story = {
  args: { name: "Move the billing settings to their own page and keep every old link working" },
};

export const Deleted: Story = { render: () => <DeletedMissionRowView /> };
