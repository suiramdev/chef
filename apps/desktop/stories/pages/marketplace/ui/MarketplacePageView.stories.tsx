import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  EntryAvatar,
  EntryRow,
  EntrySection,
} from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";
import {
  MarketplacePageView,
  NothingFoundView,
} from "../../../../src/renderer/pages/marketplace/ui/MarketplacePageView";

const clear = fn();

const meta = {
  title: "Marketplace/Page",
  component: MarketplacePageView,
  parameters: { layout: "fullscreen" },
  args: {
    title: "Agents",
    description: "Teammates with one job each. Install one, then mention it with @ in a mission.",
    tab: "browse",
    onTabChange: fn(),
    installedCount: 2,
    query: "",
    onQueryChange: fn(),
    add: <Button variant="outline">New agent</Button>,
    children: (
      <EntrySection title="Coding" count={1}>
        <EntryRow
          media={<EntryAvatar avatar="chef" />}
          name="Reviewer"
          description="Finds bugs before you merge."
        />
      </EntrySection>
    ),
  },
} satisfies Meta<typeof MarketplacePageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Browse: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.type(canvas.getByRole("searchbox", { name: "Search the Marketplace" }), "r");
    await expect(args.onQueryChange).toHaveBeenCalledWith("r");
    await userEvent.click(canvas.getByRole("tab", { name: /Installed/ }));
    await expect(args.onTabChange).toHaveBeenCalledWith("installed");
  },
};

export const Installed: Story = {
  args: { tab: "installed", installedCount: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("searchbox", { name: "Search installed agents" })).toBeVisible();
    await expect(canvas.getByRole("tab", { name: "Installed" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  },
};

export const NothingFound: Story = {
  args: {
    query: "gardening",
    children: (
      <NothingFoundView
        query="gardening"
        hint="Try another word, or add your own from npm, Git or a folder."
        onClear={clear}
      />
    ),
  },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Clear search" }));
    await expect(clear).toHaveBeenCalledOnce();
    await userEvent.type(canvas.getByRole("searchbox"), "{Escape}");
    await expect(args.onQueryChange).toHaveBeenCalledWith("");
  },
};
