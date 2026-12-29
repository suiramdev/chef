import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { RemoveEntryDialogView } from "../../../../src/renderer/pages/marketplace/ui/RemoveEntryDialogView";

const meta = {
  title: "Marketplace/Remove entry",
  component: RemoveEntryDialogView,
  args: {
    name: "Reviewer",
    description: "Its chat with you is deleted too. Its replies stay in your missions.",
    skills: undefined,
    alsoRemove: false,
    onAlsoRemoveChange: fn(),
    pending: false,
    error: undefined,
    onClose: fn(),
    onRemove: fn(),
  },
} satisfies Meta<typeof RemoveEntryDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Question: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await expect(args.onRemove).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const UnusedSkills: Story = {
  args: { skills: "review-pr and write-tests" },
  play: async ({ args }) => {
    await userEvent.click(
      await screen.findByRole("checkbox", { name: "Also remove review-pr and write-tests" }),
    );

    await expect(args.onAlsoRemoveChange).toHaveBeenCalledWith(true, expect.anything());
  },
};

export const Removing: Story = {
  args: { skills: "review-pr and write-tests", alsoRemove: true, pending: true },
  play: async ({ args }) => {
    await expect(await screen.findByRole("button", { name: "Remove" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).not.toHaveBeenCalled();
  },
};

export const Failed: Story = { args: { error: "The local service didn’t answer." } };
