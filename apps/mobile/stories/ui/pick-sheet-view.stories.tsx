import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import { Row } from "../../src/ui/list";
import { PickSheetView } from "../../src/ui/pick-sheet-view";

const meta = {
  title: "UI/Pick sheet",
  component: PickSheetView,
  args: {
    open: true,
    title: "Project",
    onQuery: fn(),
    onClose: fn(),
    children: (
      <>
        <Row title="Recipes" trail="check" onPress={fn()} />
        <Row title="Website" detail="2 repositories" onPress={fn()} />
        <Row title="Archive" tone="dim" />
      </>
    ),
  },
} satisfies Meta<typeof PickSheetView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Options: Story = {};

export const Searchable: Story = {
  args: { search: "Search projects", note: "You can move it later." },
  play: async ({ args, userEvent }) => {
    await userEvent.type(await screen.findByRole("textbox", { name: "Search projects" }), "r");
    await expect(args.onQuery).toHaveBeenCalledWith("r");
  },
};

export const NothingMatches: Story = {
  args: { search: "Search projects", query: "soup", empty: "Nothing matches." },
};
