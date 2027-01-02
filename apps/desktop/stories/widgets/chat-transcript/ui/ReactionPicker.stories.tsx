import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { ReactionPicker } from "../../../../src/renderer/widgets/chat-transcript/ui/ReactionPicker";

const meta = {
  title: "Chat transcript/Reaction picker",
  component: ReactionPicker,
  argTypes: { open: { control: false } },
  args: { open: true, align: "start", reacted: ["🎉"], onOpenChange: fn(), onPick: fn() },
} satisfies Meta<typeof ReactionPicker>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Quick: Story = {
  play: async ({ args }) => {
    await expect(await screen.findByRole("button", { name: "Party popper" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await userEvent.click(screen.getByRole("button", { name: "Thumbs up" }));
    await expect(args.onPick).toHaveBeenCalledWith("👍");
    await expect(args.onOpenChange).toHaveBeenCalledWith(false);
  },
};

export const AllEmoji: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "More emoji" }));
    await waitFor(() => expect(screen.getByRole("group", { name: "All emoji" })).toBeVisible());
    await userEvent.click(screen.getByRole("button", { name: "Pizza" }));
    await expect(args.onPick).toHaveBeenCalledWith("🍕");
  },
};
