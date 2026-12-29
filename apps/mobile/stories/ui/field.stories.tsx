import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { Button } from "../../src/ui/controls";
import { Field, SearchField } from "../../src/ui/field";

const search = fn();

const meta = {
  title: "UI/Field",
  component: Field,
  args: { label: "Name", placeholder: "Release Notes", onChangeText: fn() },
} satisfies Meta<typeof Field>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { help: "You can change it later." },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Name" }), "Chef");
    await expect(args.onChangeText).toHaveBeenLastCalledWith("Chef");
  },
};

export const WithError: Story = { args: { error: "Another agent has this name." } };

export const WithWarning: Story = { args: { warning: "This name is very long." } };

export const Area: Story = {
  args: { label: "Instructions", area: true, defaultValue: "Explain each change in one line." },
};

export const Mono: Story = {
  args: { label: "Command", mono: true, defaultValue: "bun run test" },
};

export const WithAction: Story = {
  args: {
    label: "Address",
    action: <Button label="Paste" size="sm" tone="ghost" onPress={fn()} />,
  },
};

export const Search: Story = {
  render: () => <SearchField value="" placeholder="Search missions" onChangeText={search} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Search missions" }), "a");
    await expect(search).toHaveBeenCalledWith("a");
  },
};
