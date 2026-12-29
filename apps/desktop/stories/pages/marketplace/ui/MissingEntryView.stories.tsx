import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { LoadingEntries } from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";
import {
  LoadingEntryView,
  MissingEntryView,
} from "../../../../src/renderer/pages/marketplace/ui/MissingEntryView";

const meta = {
  title: "Marketplace/Missing entry",
  component: MissingEntryView,
  parameters: { layout: "fullscreen" },
  args: { section: "skills" },
} satisfies Meta<typeof MissingEntryView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Missing: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Not in the Marketplace" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Browse the Marketplace" })).toHaveAttribute(
      "href",
      "/marketplace/skills",
    );
  },
};

export const Loading: Story = {
  render: () => (
    <LoadingEntryView>
      <LoadingEntries />
    </LoadingEntryView>
  ),
};
