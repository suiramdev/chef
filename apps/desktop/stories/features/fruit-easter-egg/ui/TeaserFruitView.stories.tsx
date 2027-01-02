import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, fn, waitFor } from "storybook/test";

import { FRUITS } from "../../../../src/renderer/features/fruit-easter-egg/lib/fruit-art";
import { TeaserFruitView } from "../../../../src/renderer/features/fruit-easter-egg/ui/TeaserFruitView";

const meta = {
  title: "Fruit game/Teaser",
  component: TeaserFruitView,
  decorators: [
    (Story) => (
      <div className="relative mt-20 h-16 w-80 rounded-control border">
        <Story />
      </div>
    ),
  ],
  args: { stage: "peek", art: FRUITS[0]!, onSlice: fn(), onLeft: fn(), onSliced: fn() },
} satisfies Meta<typeof TeaserFruitView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Peek: Story = {
  play: async ({ args, canvas }) => {
    fireEvent.click(canvas.getByRole("button", { name: "Slice the fruit" }));
    await expect(args.onSlice).toHaveBeenCalledOnce();
  },
};

export const Pear: Story = { args: { art: FRUITS[4]! } };

export const Leaving: Story = {
  args: { stage: "leaving" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Slice the fruit" })).toBeDisabled();
  },
};

export const Sliced: Story = {
  args: { stage: "sliced" },
  play: async ({ args }) => {
    await waitFor(() => expect(args.onSliced).toHaveBeenCalled(), { timeout: 3000 });
  },
};
