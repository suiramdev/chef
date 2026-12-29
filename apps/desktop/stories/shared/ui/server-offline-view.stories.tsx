import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { ServerOfflineView } from "../../../src/renderer/shared/ui/server-offline-view";

const meta = {
  title: "Shared/Server offline",
  component: ServerOfflineView,
  args: {
    name: "Studio",
    state: "offline",
    description: "Its missions come back when it does.",
    retrying: false,
    onRetry: fn(),
  },
} satisfies Meta<typeof ServerOfflineView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Offline: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

export const Connecting: Story = { args: { state: "connecting" } };

export const Refused: Story = {
  args: { state: "refused", description: "It runs an older version of Chef." },
};
