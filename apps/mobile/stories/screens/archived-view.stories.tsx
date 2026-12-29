import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  ArchivedMissionRowView,
  ArchivedMissionSheet,
  ArchivedServerView,
  ArchivedView,
} from "../../src/screens/archived-view";

const restore = fn();
const remove = fn();

const rows = [
  <ArchivedMissionRowView
    key="scaling"
    name="Fix the scaling test"
    project="Recipes"
    archived="3d"
    connected
    onRestore={restore}
    onPress={fn()}
    onLongPress={fn()}
  />,
  <ArchivedMissionRowView
    key="import"
    name="Import recipes from a link"
    project="No project"
    archived="2w"
    connected
    onRestore={fn()}
    onPress={fn()}
    onLongPress={fn()}
  />,
];

const meta = {
  title: "Screens/Archived",
  component: ArchivedView,
  args: {
    query: "",
    onQuery: fn(),
    searching: false,
    empty: false,
    children: (
      <ArchivedServerView title={null} count={2}>
        {rows}
      </ArchivedServerView>
    ),
  },
} satisfies Meta<typeof ArchivedView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OneServer: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getAllByRole("button", { name: "Restore" })[0]!);
    await expect(restore).toHaveBeenCalled();
    await userEvent.type(canvas.getByRole("textbox"), "s");
    await expect(args.onQuery).toHaveBeenCalledWith("s");
  },
};

export const SeveralServers: Story = {
  args: {
    children: [
      <ArchivedServerView key="studio" title="Studio" count={2}>
        {rows}
      </ArchivedServerView>,
      <ArchivedServerView key="laptop" title="Laptop" count={1}>
        <ArchivedMissionRowView
          name="Try the new grid"
          project="Deleted project"
          archived="1mo"
          connected={false}
          onRestore={fn()}
          onPress={fn()}
          onLongPress={fn()}
        />
      </ArchivedServerView>,
    ],
  },
};

export const NothingArchived: Story = { args: { empty: true, children: undefined } };

export const NothingMatches: Story = {
  args: { empty: true, query: "soup", searching: true, children: undefined },
};

export const HeldMission: Story = {
  args: {
    sheet: (
      <ArchivedMissionSheet
        open
        name="Fix the scaling test"
        canDelete
        onClose={fn()}
        onRestore={fn()}
        onDelete={remove}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: /Delete permanently/ }));
    await expect(remove).toHaveBeenCalled();
  },
};
