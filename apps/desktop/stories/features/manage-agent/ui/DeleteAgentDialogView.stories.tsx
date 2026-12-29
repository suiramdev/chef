import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { DeleteAgentDialogView } from "../../../../src/renderer/features/manage-agent/ui/DeleteAgentDialogView";

const meta = {
  title: "Agents/Delete dialog",
  component: DeleteAgentDialogView,
  argTypes: { open: { control: false } },
  args: { name: "Dev", open: true, onOpenChange: fn(), onDelete: fn() },
} satisfies Meta<typeof DeleteAgentDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Delete agent" }));
    await expect(args.onDelete).toHaveBeenCalledOnce();
  },
};
