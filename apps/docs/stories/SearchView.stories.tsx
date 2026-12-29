import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { SearchView } from "../src/components/SearchView";

const meta = {
  title: "Docs/Search",
  component: SearchView,
  args: { open: true, onOpenChange: fn(), search: "", onSearchChange: fn() },
  argTypes: { open: { control: false } },
  render: function Render(args) {
    const [search, setSearch] = useState(args.search);

    return <SearchView {...args} search={search} onSearchChange={setSearch} />;
  },
} satisfies Meta<typeof SearchView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const input = await body.findByPlaceholderText("Search");

    await userEvent.type(input, "missions");
    await expect(input).toHaveValue("missions");
  },
};

export const Loading: Story = { args: { search: "missions", isLoading: true } };
