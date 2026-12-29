import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { PluginOrderDialogView } from "../../../../src/renderer/pages/marketplace/ui/PluginOrderDialogView";

const meta = {
  title: "Marketplace/Plug-in order",
  component: PluginOrderDialogView,
  args: {
    ids: ["Focus timer", "Compact header", "Web access"],
    nameOf: (name) => name,
    onReorder: fn(),
    onClose: fn(),
    onSave: fn(),
  },
} satisfies Meta<typeof PluginOrderDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ThreePlugins: Story = {
  play: async ({ args }) => {
    await expect(await screen.findByText("Compact header")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save order" }));
    await expect(args.onSave).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
