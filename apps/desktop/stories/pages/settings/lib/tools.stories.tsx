import type { Meta, StoryObj } from "@storybook/react-vite";

import { ToolStatusBadge, ToolStatusIcon } from "../../../../src/renderer/pages/settings/lib/tools";

const meta = {
  title: "Settings/Tool status",
  component: ToolStatusBadge,
  args: {
    status: "installed",
  },
} satisfies Meta<typeof ToolStatusBadge>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Installed: Story = {};

export const Missing: Story = { args: { status: "missing" } };

export const Unavailable: Story = { args: { status: "error" } };

export const Icons: Story = {
  render: () => (
    <div className="flex gap-3">
      <ToolStatusIcon status="installed" className="size-5" />
      <ToolStatusIcon status="missing" className="size-5" />
      <ToolStatusIcon status="error" className="size-5" />
    </div>
  ),
};
