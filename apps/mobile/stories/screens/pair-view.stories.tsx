import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { CheckingStepView } from "../../src/screens/pair-view";

const meta = {
  title: "Screens/Pair",
  component: CheckingStepView,
  args: { host: "studio.local", onBack: fn() },
} satisfies Meta<typeof CheckingStepView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Checking: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await expect(args.onBack).toHaveBeenCalled();
  },
};
