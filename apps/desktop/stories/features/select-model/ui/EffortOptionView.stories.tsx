import { DropdownMenuRadioItem } from "@chef/ui/components/dropdown-menu";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { EffortOptionView } from "../../../../src/renderer/features/select-model/ui/EffortOptionView";

const meta = {
  title: "Models/Effort option",
  component: EffortOptionView,
  decorators: [
    (Story) => (
      <div className="w-64">
        <Story />
      </div>
    ),
  ],
  args: {
    label: "High",
    value: "high",
    onValueChange: fn(),
    children: (
      <>
        <DropdownMenuRadioItem value="default" closeOnClick>
          Default
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="low" closeOnClick>
          Low
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="high" closeOnClick>
          High
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="auto" disabled>
          Auto — link a classifier model
        </DropdownMenuRadioItem>
      </>
    ),
  },
} satisfies Meta<typeof EffortOptionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Chosen: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Effort/ }));
    await expect(await screen.findByRole("menuitemradio", { name: "High" })).toBeChecked();
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Low" }));
    await expect(args.onValueChange).toHaveBeenCalled();
  },
};

export const Default: Story = { args: { label: "Default", value: "default" } };
