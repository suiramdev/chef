import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { Txt } from "../../src/ui/text";

const meta = {
  title: "UI/Text",
  component: Txt,
  args: { children: "Your missions, away from your desk" },
} satisfies Meta<typeof Txt>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Body: Story = {};

export const Display: Story = { args: { variant: "display" } };

export const Heading: Story = { args: { variant: "heading" } };

export const Title: Story = { args: { variant: "title" } };

export const Item: Story = { args: { variant: "item" } };

export const Label: Story = { args: { variant: "label" } };

export const Small: Story = { args: { variant: "small", tone: "mutedForeground" } };

export const Caption: Story = { args: { variant: "caption", tone: "removed" } };

export const Mono: Story = { args: { variant: "mono", children: "bun run test" } };
