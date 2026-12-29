import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { ShortcutRecorder } from "../../../../src/renderer/pages/settings/ui/ShortcutRecorder";

const meta = {
  title: "Settings/Shortcut recorder",
  component: ShortcutRecorder,
  args: {
    label: "Open in a new tab",
    shortcut: ["shift"],
    onRecord: fn(),
  },
} satisfies Meta<typeof ShortcutRecorder>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Saved: Story = {};

export const Recording: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button"));
    await expect(
      canvas.getByRole("button", { name: "Recording shortcut for Open in a new tab" }),
    ).toHaveAccessibleDescription(
      "Hold the modifier keys you want, then release them. Esc cancels.",
    );
  },
};

export const Records: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button"));
    await userEvent.keyboard("{Alt>}{/Alt}");
    await expect(args.onRecord).toHaveBeenCalledWith(["alt"]);
    await expect(canvas.getByRole("button", { name: /Change$/ })).toBeVisible();
  },
};

export const RejectsLetters: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button"));
    await userEvent.keyboard("k");
    await expect(canvas.getByText(/The click completes the shortcut/)).toBeVisible();
    await expect(args.onRecord).not.toHaveBeenCalled();
  },
};
