import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import {
  EntryAction,
  EntrySection,
} from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";
import { SkillEntryRowView } from "../../../../src/renderer/pages/marketplace/ui/SkillEntryRowView";

const install = fn();
const update = fn();

const meta = {
  title: "Marketplace/Skill entry row",
  component: SkillEntryRowView,
  parameters: { layout: "padded" },
  args: {
    slug: "review-pr",
    kind: "skill",
    category: "coding",
    summary: "Reviews a pull request for correctness and style.",
    children: (
      <EntryAction
        name="review-pr"
        installed={false}
        update={false}
        busy={false}
        onInstall={install}
        onUpdate={update}
      />
    ),
  },
  render: (args) => (
    <EntrySection title="Coding">
      <SkillEntryRowView {...args} />
    </EntrySection>
  ),
} satisfies Meta<typeof SkillEntryRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Skill: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole("link", { name: "review-pr" })).toHaveAttribute(
      "href",
      "/marketplace/skills/review-pr",
    );

    await userEvent.click(canvas.getByRole("button", { name: "Install review-pr" }));
    await expect(install).toHaveBeenCalledOnce();
  },
};

export const Pack: Story = {
  args: {
    slug: "chef-essentials",
    kind: "pack",
    summary: "Planning, writing less code and checking the work.",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Pack")).toBeVisible();
  },
};

export const UpdateAvailable: Story = {
  args: {
    children: (
      <EntryAction
        name="review-pr"
        installed
        update
        busy={false}
        onInstall={install}
        onUpdate={update}
      />
    ),
  },
};
