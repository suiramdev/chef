import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";

import { DitherHero } from "../../../../src/renderer/widgets/dither-hero/ui/DitherHero";

const meta = {
  title: "Home/Dither hero",
  component: DitherHero,
  parameters: { layout: "fullscreen" },
  args: { wallpaper: null },
  render: (args) => (
    <div className="relative h-104 w-full">
      <DitherHero {...args} />
    </div>
  ),
} satisfies Meta<typeof DitherHero>;

export default meta;

type Story = StoryObj<typeof meta>;

export const DefaultWallpaper: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector("canvas[data-ready]")).not.toBeNull());
  },
};

export const ReadingWallpaper: Story = {
  args: { wallpaper: undefined },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("canvas")).not.toHaveAttribute("data-ready");
  },
};
