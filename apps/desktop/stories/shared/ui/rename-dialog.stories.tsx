import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { RenameDialog } from "../../../src/renderer/shared/ui/rename-dialog";

const meta = {
  title: "Shared/Rename dialog",
  component: RenameDialog,
  argTypes: { open: { control: false } },
  args: {
    subject: "mission",
    name: "Fix the sidebar scroll",
    open: true,
    onOpenChange: fn(),
    onRename: async () => {},
  },
} satisfies Meta<typeof RenameDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Mission: Story = {
  play: async ({ args }) => {
    const input = await screen.findByRole("textbox", { name: "Name" });

    await waitFor(() => expect(input).toHaveFocus());
    await expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.clear(input);
    await userEvent.type(input, "Fix the sidebar on small windows");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(args.onOpenChange).toHaveBeenCalledWith(false));
  },
};

export const Account: Story = { args: { subject: "account", name: "Work", maxLength: 40 } };
