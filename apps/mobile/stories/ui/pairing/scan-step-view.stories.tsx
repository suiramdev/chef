import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { ScanStepView } from "../../../src/ui/pairing/scan-step-view";

const meta = {
  title: "UI/Pairing/Scan step",
  component: ScanStepView,
  args: {
    camera: "ready",
    onTorch: fn(),
    onOpenSettings: fn(),
    onManual: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof ScanStepView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Turn on the flashlight" }));
    await expect(args.onTorch).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Enter address" }));
    await expect(args.onManual).toHaveBeenCalled();
  },
};

export const FlashlightOn: Story = { args: { torch: true } };

export const Checking: Story = { args: { camera: "checking" } };

export const AnotherCode: Story = { args: { foreign: "https://example.com/menu" } };

export const Denied: Story = {
  args: { camera: "denied" },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open Settings" }));
    await expect(args.onOpenSettings).toHaveBeenCalled();
  },
};

export const NoCamera: Story = { args: { camera: "unavailable" } };
