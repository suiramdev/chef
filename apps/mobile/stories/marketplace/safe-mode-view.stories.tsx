import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { SafeModeBannerView } from "../../src/marketplace/safe-mode-view";

const meta = {
  title: "Marketplace/Safe mode",
  component: SafeModeBannerView,
  args: {
    server: "Studio",
    detail: "Chef couldn’t start with them on.",
    onTurnOn: fn(),
  },
} satisfies Meta<typeof SafeModeBannerView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const AfterFailedStart: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Turn plug-ins back on" }));
    await expect(args.onTurnOn).toHaveBeenCalled();
  },
};

export const TurningOn: Story = { args: { busy: true } };

export const ReadOnly: Story = { args: { onTurnOn: undefined } };
