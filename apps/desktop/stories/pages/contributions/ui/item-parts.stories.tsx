import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, userEvent } from "storybook/test";

import {
  Ago,
  BranchName,
  ForgeLogo,
  ItemStateBadge,
  LabelBadge,
  LineCounts,
  Person,
  PersonAvatar,
} from "../../../../src/renderer/pages/contributions/ui/item-parts";

const meta = {
  title: "Contributions/Item parts",
  component: ItemStateBadge,
  args: { kind: "pull-request", state: "open", draft: false },
} satisfies Meta<typeof ItemStateBadge>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OpenRequest: Story = {};

export const DraftRequest: Story = {
  args: { draft: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Draft")).toBeVisible();
  },
};

export const MergedRequest: Story = { args: { state: "merged" } };

export const ClosedRequest: Story = { args: { state: "closed" } };

export const OpenIssue: Story = { args: { kind: "issue" } };

export const ClosedIssue: Story = { args: { kind: "issue", state: "closed" } };

export const Branch: Story = {
  render: () => <BranchName name="sam/keep-sidebar" />,
  play: async ({ canvas }) => {
    await userEvent.hover(
      canvas.getByRole("button", { name: "Copy the branch name sam/keep-sidebar" }),
    );

    await expect(await screen.findByText("Copy branch name")).toBeInTheDocument();
  },
};

export const You: Story = {
  render: () => <Person name="sam" viewer="sam" you />,
  play: async ({ canvas }) => {
    await expect(canvas.getByText("sam (you)")).toBeVisible();
  },
};

export const UnknownPerson: Story = { render: () => <Person name={null} /> };

export const Avatar: Story = { render: () => <PersonAvatar name="alex-doe" /> };

export const Label: Story = { render: () => <LabelBadge name="bug" color="d73a4a" /> };

export const LabelWithoutColor: Story = { render: () => <LabelBadge name="bug" color="" /> };

export const Lines: Story = { render: () => <LineCounts additions={128} deletions={9} /> };

export const Time: Story = {
  render: () => (
    <Ago timestamp="2026-03-10T09:00:00Z" now={Date.parse("2026-03-10T12:00:00Z")} verb="opened" />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("opened 3h ago")).toBeVisible();
  },
};

export const GitHub: Story = { render: () => <ForgeLogo provider="github" /> };

export const GitLab: Story = { render: () => <ForgeLogo provider="gitlab" /> };
