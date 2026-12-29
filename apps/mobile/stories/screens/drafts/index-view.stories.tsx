import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { DraftGroupView, DraftRowView, DraftsView } from "../../../src/screens/drafts/index-view";

const openDraft = fn();

const meta = {
  title: "Screens/Drafts",
  component: DraftsView,
  args: {
    onNew: fn(),
    searchable: true,
    query: "",
    onQuery: fn(),
    empty: false,
    children: [
      <DraftGroupView key="recipes" project="Recipes" server="Studio" count={2}>
        <DraftRowView
          title="Scale ingredients"
          body={"Let people pick\nhow many servings they cook."}
          started={false}
          updated="2h"
          onPress={openDraft}
        />
        <DraftRowView title="Untitled" body="" started={false} updated="3d" onPress={fn()} />
        <DraftRowView
          title="Dark mode"
          body="Follow the phone’s appearance."
          started
          updated="1w"
          onPress={fn()}
        />
      </DraftGroupView>,
      <DraftGroupView key="website" project="Website" count={1}>
        <DraftRowView
          title="New landing page"
          body="Lead with the demo."
          started={false}
          updated="5m"
          onPress={fn()}
        />
      </DraftGroupView>,
    ],
  },
} satisfies Meta<typeof DraftsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Drafts: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Scale ingredients/ }));
    await expect(openDraft).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "New draft" }));
    await expect(args.onNew).toHaveBeenCalled();
  },
};

export const NoDrafts: Story = {
  args: { empty: true, searchable: false, onNew: undefined, children: undefined },
};

export const NothingMatches: Story = {
  args: { empty: true, query: "soup", children: undefined },
};
