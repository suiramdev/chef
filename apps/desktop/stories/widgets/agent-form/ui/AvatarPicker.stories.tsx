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
  args: { value: "triangle-ff8a00-round", taken: [], onValueChange: fn() },
} satisfies Meta<typeof AvatarPicker>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Named: Story = {
  play: async ({ args, canvas }) => {
    const shapes = within(canvas.getByRole("radiogroup", { name: "Shape" })).getAllByRole("radio");

    await userEvent.click(shapes[0]!);
    await expect(args.onValueChange).toHaveBeenCalledWith("circle-ff8a00-round");
    await userEvent.keyboard("{End}");
    await expect(shapes.at(-1)).toHaveFocus();
    await userEvent.click(canvas.getByRole("button", { name: "Random" }));
    await expect(args.onValueChange).toHaveBeenCalledTimes(3);
  },
};

export const CustomColor: Story = {
  args: { value: "square-123456-wide" },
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
