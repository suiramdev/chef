import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { KeyCap, KeyCaps } from "../components/fluid/lib/key-cap";

const meta = {
  title: "Fluid/Key Cap",
  component: KeyCap,
  args: { children: "K", tone: "default" },
  argTypes: { tone: { control: "inline-radio", options: ["default", "inverted"] } },
} satisfies Meta<typeof KeyCap>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Letter: Story = {};

export const Glyph: Story = { args: { children: "⌘" } };

export const Inverted: Story = {
  args: { tone: "inverted" },
  decorators: [
    (Story) => (
      <div className="rounded-control bg-foreground p-3">
        <Story />
      </div>
    ),
  ],
};

export const Combination: Story = {
  render: () => <KeyCaps keys="⌘⇧K" />,
  play: async ({ canvas }) => {
    for (const key of ["⌘", "⇧", "K"]) await expect(canvas.getByText(key)).toBeVisible();
  },
};
