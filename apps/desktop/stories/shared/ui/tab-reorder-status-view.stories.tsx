import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { TabReorderStatusView } from "../../../src/renderer/shared/ui/tab-reorder-status-view";

const meta = {
  title: "Shared/Tab reorder status",
  component: TabReorderStatusView,
  args: {
    instructionsId: "tab-instructions",
    announcement: "Files, tab 2 of 3",
    label: "Tab order",
  },
} satisfies Meta<typeof TabReorderStatusView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Moved: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status", { name: "Tab order" })).toHaveTextContent(
      "Files, tab 2 of 3",
    );
  },
};
