import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { ToastView } from "../../src/ui/toast-view";

const meta = {
  title: "UI/Toast",
  component: ToastView,
  args: { text: "Mission archived", icon: "check" },
} satisfies Meta<typeof ToastView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Done: Story = {};

export const Failed: Story = { args: { text: "The computer didn’t answer.", icon: "warning" } };

export const WithAction: Story = {
  args: { actionLabel: "Undo", onAction: fn() },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Undo" }));
    await expect(args.onAction).toHaveBeenCalled();
  },
};
