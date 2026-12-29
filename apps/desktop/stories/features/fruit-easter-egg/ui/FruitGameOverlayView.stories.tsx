import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { FruitGameOverlayView } from "../../../../src/renderer/features/fruit-easter-egg/ui/FruitGameOverlayView";

const meta = {
  title: "Fruit game/Overlay",
  component: FruitGameOverlayView,
  args: { score: 12, best: 48, onPointerMove: fn(), onPointerLeave: fn(), onClose: fn() },
} satisfies Meta<typeof FruitGameOverlayView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Playing: Story = {
  play: async ({ args }) => {
    await expect(
      await screen.findByRole("dialog", { name: "Fruit slicing minigame" }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Close game" }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
