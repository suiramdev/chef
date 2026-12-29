import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { ConfirmDialog } from "../../../../src/renderer/pages/settings/ui/ConfirmDialog";

const meta = {
  title: "Settings/Confirm dialog",
  component: ConfirmDialog,
  argTypes: { open: { control: false } },
  args: {
    open: true,
    onOpenChange: fn(),
    title: "Stop letting devices connect?",
    description: "Your phone loses its connection until you turn this on again.",
    action: "Turn off",
    confirm: async () => {},
  },
} satisfies Meta<typeof ConfirmDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Question: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(args.onOpenChange).toHaveBeenCalledWith(false));
  },
};

export const Destructive: Story = {
  args: {
    title: "Remove Phone?",
    description: "It needs a new code to connect again.",
    action: "Remove device",
    destructive: true,
  },
};

export const Failed: Story = {
  args: {
    confirm: async () => {
      throw new Error("The local service didn’t answer.");
    },
  },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(screen.getByText(/The local service didn’t answer/)).toBeVisible());
    await expect(args.onOpenChange).not.toHaveBeenCalled();
  },
};
