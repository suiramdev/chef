import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { ButtonLink } from "../src/components/ButtonLink";
import { GitHubIcon } from "../src/components/GitHubIcon";

const meta = {
  title: "Button link",
  component: ButtonLink,
  args: { children: "View on GitHub", href: "#", tone: "ink" },
} satisfies Meta<typeof ButtonLink>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ink: Story = {};

export const Cotton: Story = { args: { tone: "cotton" } };

export const Outline: Story = { args: { tone: "outline" } };

export const WithIcon: Story = { args: { tone: "outline", icon: <GitHubIcon /> } };

export const IconOnly: Story = {
  args: { tone: "outline", icon: <GitHubIcon />, iconOnly: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "View on GitHub" })).toBeVisible();
  },
};
