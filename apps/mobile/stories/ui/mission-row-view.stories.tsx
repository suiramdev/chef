import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { MissionRowView } from "../../src/ui/mission-row-view";

const meta = {
  title: "UI/Mission row",
  component: MissionRowView,
  args: {
    name: "Fix the scaling test",
    meta: "Bug Fixer, Recipes",
    time: "2h",
    status: "idle",
    onPress: fn(),
    onLongPress: fn(),
  },
} satisfies Meta<typeof MissionRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Idle: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Fix the scaling test/ }));
    await expect(args.onPress).toHaveBeenCalled();
  },
};

export const Working: Story = { args: { status: "busy", meta: "Bug Fixer is working" } };

export const Unread: Story = { args: { status: "unread", pullRequest: "open" } };

export const NeedsAttention: Story = { args: { status: "attention", meta: "Waiting for you" } };

export const Merged: Story = { args: { pullRequest: "merged" } };

export const Nested: Story = { args: { nested: true } };

export const Offline: Story = { args: { offline: true } };

export const Selected: Story = { args: { selected: true } };

export const Selectable: Story = { args: { selected: false } };

export const LongName: Story = {
  args: { name: "Turn the notes from last week into small missions and say no to the rest" },
};
