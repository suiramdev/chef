import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { MissionStatusIcon } from "../../../../src/renderer/entities/mission/ui/MissionStatusIcon";

const meta = {
  title: "Entities/Mission status icon",
  component: MissionStatusIcon,
  args: { status: "In progress" },
} satisfies Meta<typeof MissionStatusIcon>;

export default meta;

type Story = StoryObj<typeof meta>;

export const InProgress: Story = {};

export const Completed: Story = {
  args: { status: "Completed" },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("svg")).toBeNull();
  },
};
