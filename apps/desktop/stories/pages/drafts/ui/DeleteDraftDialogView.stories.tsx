import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { DeleteDraftDialogView } from "../../../../src/renderer/pages/drafts/ui/DeleteDraftDialogView";

const meta = {
  title: "Drafts/Delete draft dialog",
  component: DeleteDraftDialogView,
  argTypes: { open: { control: false } },
  args: {
    title: "Search in settings",
    open: true,
    onOpenChange: fn(),
    onDelete: fn(),
  },
} satisfies Meta<typeof DeleteDraftDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args }) => {
    await expect(
      await screen.findByRole("alertdialog", { name: "Delete “Search in settings”?" }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await expect(args.onDelete).toHaveBeenCalledOnce();
  },
};

export const Cancelled: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await expect(args.onOpenChange).toHaveBeenCalled();
    await expect(args.onDelete).not.toHaveBeenCalled();
  },
};
