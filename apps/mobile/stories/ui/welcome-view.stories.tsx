import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { AvatarView } from "../../src/ui/avatar-view";
import { WelcomeView } from "../../src/ui/welcome-view";

const meta = {
  title: "UI/Welcome",
  component: WelcomeView,
  args: {
    avatar: <AvatarView avatar="chef" size={92} />,
    onScan: fn(),
    onEnterAddress: fn(),
  },
} satisfies Meta<typeof WelcomeView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Scan QR code" }));
    await expect(args.onScan).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Enter address" }));
    await expect(args.onEnterAddress).toHaveBeenCalled();
  },
};
