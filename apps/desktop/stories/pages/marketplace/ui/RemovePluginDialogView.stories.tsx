import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { RemovePluginDialogView } from "../../../../src/renderer/pages/marketplace/ui/RemovePluginDialogView";

const meta = {
  title: "Marketplace/Remove plug-in",
  component: RemovePluginDialogView,
  args: {
    name: "pi-web-access",
    description:
      "Its extension, search, stop loading. Open conversations that use them reload. Chef deletes the package from its Pi folder.",
    hasData: false,
    deleteData: false,
    onDeleteDataChange: fn(),
    pending: false,
    error: null,
    onClose: fn(),
    onRemove: fn(),
  },
} satisfies Meta<typeof RemovePluginDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Question: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await expect(args.onRemove).toHaveBeenCalledOnce();
  },
};

export const SavedData: Story = {
  args: { hasData: true },
  play: async ({ args }) => {
    await userEvent.click(
      await screen.findByRole("checkbox", { name: "Also delete any data and secrets it saved" }),
    );

    await expect(args.onDeleteDataChange).toHaveBeenCalledWith(true);
  },
};

export const Removing: Story = {
  args: { hasData: true, deleteData: true, pending: true },
  play: async ({ args }) => {
    await expect(await screen.findByRole("button", { name: "Remove" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).not.toHaveBeenCalled();
  },
};

export const Failed: Story = { args: { error: "npm couldn’t remove the package." } };
