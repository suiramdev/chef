import { IconBranchSwitch } from "@pixilui/icons/react/branch-switch";
import type { Meta, StoryObj } from "@storybook/react-vite";

import { DetailRow } from "../../../src/renderer/shared/ui/detail-row";

const meta = {
  title: "Shared/Detail row",
  component: DetailRow,
  decorators: [
    (Story) => (
      <dl className="w-80 text-body">
        <Story />
      </dl>
    ),
  ],
  args: { Icon: IconBranchSwitch, label: "Branch", children: "main" },
} satisfies Meta<typeof DetailRow>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Text: Story = {};

export const Long: Story = {
  args: {
    children: <span className="truncate">chef/move-the-billing-settings-to-their-own-page</span>,
  },
};
