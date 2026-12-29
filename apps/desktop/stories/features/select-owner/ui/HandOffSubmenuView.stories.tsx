import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  HandOffSubmenuView,
  HandOffOptionView,
} from "../../../../src/renderer/features/select-owner/ui/HandOffSubmenuView";

const meta = {
  title: "Missions/Hand off submenu",
  component: HandOffSubmenuView,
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
    label: "Hand off",
    value: "dev",
    onValueChange: fn(),
    parts: {
      Sub: DropdownMenuSub,
      SubTrigger: DropdownMenuSubTrigger,
      SubContent: DropdownMenuSubContent,
      RadioGroup: DropdownMenuRadioGroup,
    },
    children: (
      <>
        <HandOffOptionView
          value="dev"
          name="Dev"
          title="Software developer"
          avatar="triangle-ff8a00-round"
          RadioItem={DropdownMenuRadioItem}
        />
        <HandOffOptionView
          value="reviewer"
          name="Reviewer"
          title="Code reviewer"
          avatar="square-3b82f6-wide"
          RadioItem={DropdownMenuRadioItem}
        />
      </>
    ),
  },
} satisfies Meta<typeof HandOffSubmenuView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Owned: Story = {
  play: async ({ args }) => {
    (await screen.findByRole("menuitem", { name: "Hand off" })).focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(await screen.findByRole("menuitemradio", { name: /^Dev/ })).toBeChecked();
    await userEvent.click(screen.getByRole("menuitemradio", { name: /^Reviewer/ }));
    await expect(args.onValueChange).toHaveBeenCalled();
  },
};

export const SeveralMissions: Story = { args: { label: "Hand off 3 missions", value: null } };
