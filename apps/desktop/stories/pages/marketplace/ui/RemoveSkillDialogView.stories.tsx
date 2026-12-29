import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { RemoveSkillDialogView } from "../../../../src/renderer/pages/marketplace/ui/RemoveSkillDialogView";

const meta = {
  title: "Marketplace/Remove skill",
  component: RemoveSkillDialogView,
  argTypes: { open: { control: false } },
  args: {
    name: "review-pr",
    directory: "~/.chef/skills/review-pr",
    fromSkillsSh: false,
    pending: false,
    error: undefined,
    open: true,
    onOpenChange: fn(),
    onRemove: fn(),
  },
} satisfies Meta<typeof RemoveSkillDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Local: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await expect(args.onRemove).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(args.onOpenChange).toHaveBeenCalledWith(false);
  },
};

export const FromSkillsSh: Story = { args: { fromSkillsSh: true } };

export const Deleting: Story = {
  args: { pending: true },
  play: async ({ args }) => {
    await expect(await screen.findByRole("button", { name: "Delete" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await expect(args.onOpenChange).not.toHaveBeenCalled();
  },
};

export const Failed: Story = { args: { error: "Chef can’t delete this folder." } };
