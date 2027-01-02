import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { PermissionsStepView } from "../../../../src/renderer/pages/onboarding/ui/PermissionsStepView";

const meta = {
  title: "Onboarding/Permissions",
  component: PermissionsStepView,
  args: {
    mode: "auto",
    notifications: false,
    disabled: false,
    onModeChange: fn(),
    onNotificationsChange: fn(),
  },
} satisfies Meta<typeof PermissionsStepView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Permissions: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("radio", { name: "Auto" })).toBeChecked();
    await userEvent.click(canvas.getByText("Ask", { exact: true }));
    await expect(args.onModeChange).toHaveBeenCalledWith("ask");
    await userEvent.click(canvas.getByRole("switch", { name: "Tell me when a mission needs me" }));
    await expect(args.onNotificationsChange).toHaveBeenCalled();
  },
};

export const Failed: Story = { args: { error: "The local service isn’t responding." } };
