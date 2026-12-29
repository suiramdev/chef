import { DropdownMenuItem, DropdownMenuSeparator } from "@chef/ui/components/dropdown-menu";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  ArchivedMissionMenuItemsView,
  ArchivedMissionMoreActionsView,
} from "../../../../src/renderer/widgets/mission-actions/ui/ArchivedMissionMenuView";

const openMenu = async () => {
  await userEvent.click(
    await screen.findByRole("button", { name: "More actions for Fix the login redirect" }),
  );

  await screen.findByRole("menu");
};

const meta = {
  title: "Missions/Archived mission menu",
  component: ArchivedMissionMenuItemsView,
  decorators: [
    (Story) => (
      <ArchivedMissionMoreActionsView name="Fix the login redirect" size="icon-sm">
        <Story />
      </ArchivedMissionMoreActionsView>
    ),
  ],
  args: {
    restoreLabel: "Restore",
    disabled: false,
    onRestore: fn(),
    onDelete: fn(),
    Item: DropdownMenuItem,
    Separator: DropdownMenuSeparator,
  },
} satisfies Meta<typeof ArchivedMissionMenuItemsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Actions: Story = {
  play: async ({ args }) => {
    await openMenu();
    await expect(screen.getAllByRole("separator")).toHaveLength(1);
    await userEvent.click(screen.getByRole("menuitem", { name: "Restore" }));
    await expect(args.onRestore).toHaveBeenCalledOnce();
  },
};

export const WithPluginActions: Story = {
  args: {
    restoreLabel: "Unarchive",
    pluginItems: <DropdownMenuItem>Copy release notes</DropdownMenuItem>,
  },
  play: async ({ args }) => {
    await openMenu();
    await expect(screen.getByRole("menuitem", { name: "Copy release notes" })).toBeInTheDocument();
    await expect(screen.getAllByRole("separator")).toHaveLength(2);
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete permanently" }));
    await expect(args.onDelete).toHaveBeenCalledOnce();
  },
};

export const StillRunning: Story = {
  args: { deletable: false },
  play: async () => {
    await openMenu();
    await expect(screen.getByRole("menuitem", { name: "Delete permanently" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
};
