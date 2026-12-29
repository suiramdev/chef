import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, fn, screen, userEvent } from "storybook/test";

import { TabContextMenu } from "../../../src/renderer/shared/ui/tab-context-menu";

const meta = {
  title: "Shared/Tab context menu",
  component: TabContextMenu,
  args: {
    tabs: ["Changes", "Files", "Terminal"],
    tab: "Files",
    onClose: fn(),
    onRename: fn(),
    children: (
      <Button type="button" variant="outline">
        Files
      </Button>
    ),
  },
} satisfies Meta<typeof TabContextMenu>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Middle: Story = {
  play: async ({ args, canvas }) => {
    fireEvent.contextMenu(canvas.getByRole("button", { name: "Files" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Close tabs to the right" }));
    await expect(args.onClose).toHaveBeenCalledWith(["Terminal"]);
  },
};

export const OnlyTab: Story = {
  args: { tabs: ["Files"], closable: false, onRename: undefined },
  play: async ({ canvas }) => {
    fireEvent.contextMenu(canvas.getByRole("button", { name: "Files" }));
    await expect(await screen.findByRole("menuitem", { name: "Close" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await expect(screen.queryByRole("menuitem", { name: "Rename" })).toBeNull();
  },
};
