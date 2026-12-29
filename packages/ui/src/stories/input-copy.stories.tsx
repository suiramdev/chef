import { InputCopy } from "@chef/ui/components/input-copy";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

const meta = {
  title: "Primitives/Input Copy",
  component: InputCopy,
  args: {
    value: "https://chef.example/pair?code=7KQ2-M9XD",
    label: "Pairing link",
    variant: "button",
    align: "right",
    onCopy: fn(),
  },
  argTypes: {
    variant: { control: "inline-radio", options: ["icon", "button"] },
    align: { control: "inline-radio", options: ["left", "right"] },
    size: { control: "inline-radio", options: ["default", "compact"] },
  },
  render: (args) => <InputCopy {...args} className="w-80" />,
} satisfies Meta<typeof InputCopy>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Labelled: Story = {
  play: async ({ canvas }) => {
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: "Copy Pairing link" })).toHaveFocus();
  },
};

export const Icon: Story = { args: { variant: "icon", label: undefined } };

export const LeftAligned: Story = { args: { align: "left" } };

export const Compact: Story = { args: { size: "compact" } };
