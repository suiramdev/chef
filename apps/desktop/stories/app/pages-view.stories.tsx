import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { PageIconView } from "../../src/renderer/app/pages-view";

const meta = {
  title: "App/Page icon",
  component: PageIconView,
  args: { page: "home" },
} satisfies Meta<typeof PageIconView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Every: Story = {
  render: () => (
    <div className="flex gap-3">
      <PageIconView page="home" />
      <PageIconView page="mission" />
      <PageIconView page="pull-request" />
      <PageIconView page="issue" />
      <PageIconView page="inbox" />
      <PageIconView page="drafts" />
      <PageIconView page="marketplace" />
      <PageIconView page="settings" />
      <PageIconView page="agent" />
      <PageIconView page="unknown" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll("svg")).toHaveLength(10);
  },
};

export const Agent: Story = { args: { page: "agent", avatar: "toque-fba634-crown" } };
