import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { PairingQr } from "../../../../src/renderer/pages/settings/ui/PairingQr";

const meta = {
  title: "Settings/Pairing QR code",
  component: PairingQr,
  args: {
    link: "chef://pair?code=ABCD-EFGH",
    expired: false,
  },
} satisfies Meta<typeof PairingQr>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("img", { name: "Pairing QR code" })).toBeVisible();
  },
};

export const Expired: Story = {
  args: { expired: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("img", { name: "Expired pairing QR code" })).toBeVisible();
  },
};
