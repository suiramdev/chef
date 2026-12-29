import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect } from "storybook/test";

import { CheckMark, LabelBadge, Labels, StateBadge } from "../../src/contributions/parts";

const meta = {
  title: "Contributions/Parts",
  component: StateBadge,
  args: { icon: "pull-request", tone: "added", label: "Open" },
} satisfies Meta<typeof StateBadge>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {};

export const Draft: Story = { args: { tone: "mutedForeground", label: "Draft" } };

export const Merged: Story = { args: { icon: "git-merge", tone: "accent", label: "Merged" } };

export const CheckMarks: Story = {
  render: () => (
    <>
      <CheckMark state="pending" />
      <CheckMark state="success" />
      <CheckMark state="failure" />
      <CheckMark state="skipped" />
    </>
  ),
};

export const LabelBadges: Story = {
  render: () => (
    <Labels>
      <LabelBadge name="bug" color="d73a4a" />
      <LabelBadge name="mobile" color="#0e8a16" />
      <LabelBadge name="no color" color="" />
    </Labels>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("bug")).toBeVisible();
  },
};
