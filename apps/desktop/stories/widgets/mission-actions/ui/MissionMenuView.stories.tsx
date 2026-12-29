import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { IconArchive } from "@pixilui/icons/react/archive";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { MissionMenuItemView } from "../../../../src/renderer/widgets/mission-actions/ui/MissionMenuView";

const meta = {
  title: "Missions/Menu item",
  component: MissionMenuItemView,
  decorators: [
    (Story) => (
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger render={<Button type="button" variant="outline" />}>
          Mission actions
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <Story />
        </DropdownMenuContent>
      </DropdownMenu>
    ),
  ],
  args: {
    label: "Rename",
    icon: <IconEdit aria-hidden="true" />,
    onSelect: fn(),
    Item: DropdownMenuItem,
    Separator: DropdownMenuSeparator,
  },
} satisfies Meta<typeof MissionMenuItemView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Action: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    await expect(args.onSelect).toHaveBeenCalledOnce();
  },
};

export const Menu: Story = {
  render: (args) => (
    <>
      <MissionMenuItemView {...args} />
      <MissionMenuItemView
        {...args}
        label="Archive"
        icon={<IconArchive aria-hidden="true" />}
        separated
      />
      <MissionMenuItemView
        {...args}
        label="Delete"
        icon={<IconDelete aria-hidden="true" />}
        destructive
      />
    </>
  ),
};
