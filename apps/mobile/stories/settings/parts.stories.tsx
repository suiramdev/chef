import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { SwitchRow } from "../../src/settings/parts";

const meta = {
  title: "Settings/Switch row",
  component: SwitchRow,
  args: {
    title: "Keep the computer awake",
    detail: "While a mission is running",
    value: false,
    onChange: fn(),
  },
} satisfies Meta<typeof SwitchRow>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Off: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "Keep the computer awake" }));
    await expect(args.onChange).toHaveBeenCalledWith(true);
  },
};

export const On: Story = { args: { value: true } };

export const Disabled: Story = { args: { disabled: true } };
