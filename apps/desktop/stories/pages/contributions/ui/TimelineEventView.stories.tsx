import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  MissionEventView,
  TimelineEventView,
  VerdictEventView,
} from "../../../../src/renderer/pages/contributions/ui/TimelineEventView";
import { AgentAvatar } from "../../../../src/renderer/shared/ui/agent-avatar";

const now = Date.parse("2026-03-10T12:00:00Z");
const timestamp = "2026-03-10T09:00:00Z";

const meta = {
  title: "Contributions/Timeline event",
  component: TimelineEventView,
  args: {
    event: "committed",
    itemKind: "pull-request",
    provider: "github",
    author: "alex-doe",
    viewer: "sam",
    detail: "Cover the narrow layout",
    commit: "4f2c9ab",
    timestamp,
    now,
  },
} satisfies Meta<typeof TimelineEventView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Committed: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("4f2c9ab")).toBeVisible();
    await expect(canvas.getByText("3h ago")).toBeVisible();
  },
};

export const CommittedOnGitLab: Story = { args: { provider: "gitlab", detail: "2 commits" } };

export const Labeled: Story = {
  args: { event: "labeled", detail: "bug", labelName: "bug", labelColor: "d73a4a" },
};

export const Unlabeled: Story = { args: { event: "unlabeled", detail: null } };

export const AssignedYou: Story = {
  args: { event: "assigned", detail: "sam" },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("assigned you")).toBeVisible();
  },
};

export const TookOn: Story = { args: { event: "assigned", detail: "alex-doe" } };

export const Unassigned: Story = { args: { event: "unassigned", detail: "robin" } };

export const ReviewRequested: Story = { args: { event: "review-requested", detail: "robin" } };

export const Closed: Story = { args: { event: "closed", detail: null } };

export const ClosedIssue: Story = {
  args: { event: "closed", itemKind: "issue", detail: "as completed" },
};

export const Reopened: Story = { args: { event: "reopened", detail: null } };

export const ReopenedIssue: Story = {
  args: { event: "reopened", itemKind: "issue", detail: null },
};

export const Merged: Story = { args: { event: "merged", detail: "main" } };

export const Ready: Story = { args: { event: "ready", detail: null } };

export const Draft: Story = { args: { event: "draft", detail: null } };

export const ForcePushed: Story = { args: { event: "force-pushed", detail: "sam/keep-sidebar" } };

export const Renamed: Story = {
  args: { event: "renamed", detail: "Keep the sidebar in place" },
};

export const Milestoned: Story = { args: { event: "milestoned", detail: "Spring release" } };

export const Referenced: Story = { args: { event: "referenced", detail: "kitchen-dev/app#7" } };

export const Note: Story = { args: { event: "note", detail: "locked this conversation" } };

export const Approved: Story = {
  render: () => (
    <VerdictEventView verdict="approved" author="sam" timestamp={timestamp} now={now} />
  ),
};

export const ChangesRequested: Story = {
  render: () => (
    <VerdictEventView verdict="changes-requested" author="sam" timestamp={timestamp} now={now} />
  ),
};

export const Reviewed: Story = {
  render: () => (
    <VerdictEventView verdict="commented" author="sam" timestamp={timestamp} now={now} />
  ),
};

export const Dismissed: Story = {
  render: () => (
    <VerdictEventView verdict="dismissed" author="sam" timestamp={timestamp} now={now} />
  ),
};

export const MissionWithAgent: Story = {
  render: () => (
    <MissionEventView
      missionId="keep-sidebar"
      missionName="Keep the sidebar in place"
      agentName="Dev"
      agentIcon={<AgentAvatar avatar="chef" className="size-4" />}
      timestamp={timestamp}
      now={now}
    />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("You started a mission with Dev")).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Keep the sidebar in place" })).toBeVisible();
  },
};

export const Mission: Story = {
  render: () => (
    <MissionEventView
      missionId="keep-sidebar"
      missionName="Keep the sidebar in place"
      timestamp={timestamp}
      now={now}
    />
  ),
};
