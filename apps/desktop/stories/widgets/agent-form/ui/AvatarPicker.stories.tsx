import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import {
  AvatarPicker,
  AvatarOptions,
} from "../../../../src/renderer/widgets/agent-form/ui/AvatarPicker";

const meta = {
  title: "Agents/Avatar picker",
  component: AvatarPicker,
  decorators: [
    (Story) => (
      <div className="w-md">
        <Story />
      </div>
    ),
  ],
  args: { value: "toque-fba634-crown", taken: [], onValueChange: fn() },
} satisfies Meta<typeof AvatarPicker>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Named: Story = {
  play: async ({ args, canvas }) => {
    const accessories = within(canvas.getByRole("radiogroup", { name: "Accessory" }));
    const colors = within(canvas.getByRole("radiogroup", { name: "Color" }));

    await userEvent.click(accessories.getByRole("radio", { name: "Headphones" }));
    await expect(args.onValueChange).toHaveBeenLastCalledWith("toque-fba634-headphones");
    await userEvent.keyboard("{End}");
    await expect(accessories.getByRole("radio", { name: "Flame" })).toHaveFocus();
    await userEvent.click(colors.getByRole("radio", { name: "Basil" }));
    await expect(args.onValueChange).toHaveBeenLastCalledWith("toque-3fa768-crown");
    await userEvent.click(canvas.getByRole("button", { name: "Random" }));
    await expect(args.onValueChange).toHaveBeenCalledTimes(4);
  },
};

export const CustomColor: Story = {
  args: { value: "toque-123456-glasses" },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText("Custom color")).toHaveValue("#123456");
  },
};

export const Disabled: Story = { args: { disabled: true } };

export const OptionsOnly: Story = {
  render: ({ value, onValueChange }) => (
    <AvatarOptions value={value} onValueChange={onValueChange} />
  ),
};
