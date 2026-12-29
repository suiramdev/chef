import type { Meta, StoryObj } from "@storybook/react-vite";

import { CheckStateIcon } from "../../../src/renderer/shared/ui/check-state";

const meta = {
  title: "Shared/Check state",
  component: CheckStateIcon,
  args: { state: "pending" },
} satisfies Meta<typeof CheckStateIcon>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Pending: Story = {};

export const Passed: Story = { args: { state: "success" } };

export const Failed: Story = { args: { state: "failure" } };

export const Skipped: Story = { args: { state: "skipped" } };

export const Small: Story = { args: { state: "success", className: "size-3", still: true } };
