import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { ResponseMarkdown } from "../../../src/renderer/shared/ui/markdown";

const meta = {
  title: "Shared/Response markdown",
  component: ResponseMarkdown,
  decorators: [
    (Story) => (
      <div className="w-xl text-body">
        <Story />
      </div>
    ),
  ],
  args: {
    text: "### What changed\n\nThe sidebar **keeps its place** when you:\n\n- open a mission\n- close `Settings`\n\n1. Pull the branch\n2. Open Chef\n\n> Nothing else moved.",
  },
} satisfies Meta<typeof ResponseMarkdown>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Text: Story = {};

export const Code: Story = {
  args: { text: "Run the tests:\n\n```sh\nbun run test\n```" },
};

export const Table: Story = {
  args: { text: "| Check | Result |\n| --- | --- |\n| Lint | Passed |\n| Types | Failed |" },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("region", { name: "Response table" })).toBeVisible();
  },
};

export const Links: Story = {
  args: {
    text: "Read [the guide](https://example.com/docs), not [this one](javascript:alert(1)).",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "the guide" })).toHaveAttribute(
      "href",
      "https://example.com/docs",
    );

    await expect(canvas.queryByRole("link", { name: "this one" })).toBeNull();
  },
};

export const RemoteImage: Story = {
  args: { text: "![The new sidebar](https://example.com/sidebar.png)" },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("img")).toBeNull();
  },
};

export const RenderedImage: Story = {
  args: {
    text: "![The Chef icon](icon.png)",
    renderImage: (_source, alt) => <img src="/assets/chef.png" alt={alt} className="size-16" />,
  },
};

export const Streaming: Story = {
  args: { text: "I’m reading the sidebar, then I’ll **fix", streaming: true },
};
