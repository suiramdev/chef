import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import TerminalDom from "../../src/ui/terminal.dom";

const meta = {
  title: "UI/Terminal",
  component: TerminalDom,
  args: { onInput: async () => {}, onSize: fn() },
  decorators: [
    (Story) => (
      <div style={{ position: "relative", height: 240 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TerminalDom>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Terminal input" })).toBeInTheDocument();
    await expect(args.onSize).toHaveBeenCalled();
  },
};
