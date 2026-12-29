import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { LabelBadge } from "../../../../src/renderer/pages/contributions/ui/item-parts";
import {
  ItemRowView,
  MissionSignalView,
} from "../../../../src/renderer/pages/contributions/ui/ItemRowView";
import { AgentAvatar } from "../../../../src/renderer/shared/ui/agent-avatar";

const meta = {
  title: "Contributions/Item row",
  component: ItemRowView,
  decorators: [
    (Story) => (
      <ul className="@container w-4xl max-w-full">
        <Story />
      </ul>
    ),
  ],
  args: {
    itemId: "github:github.com:kitchen-dev/api:pull-request:42",
    title: "Keep the sidebar in place when a mission opens",
    stateLabel: "Open pull request",
    kind: "pull-request",
    state: "open",
    provider: "github",
    reference: "kitchen-dev/api#42",
    created: "2026-03-08T12:00:00Z",
    author: "alex-doe",
    updated: "2026-03-10T09:00:00Z",
    now: Date.parse("2026-03-10T12:00:00Z"),
    focusable: true,
    onOpen: fn(),
  },
} satisfies Meta<typeof ItemRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OpenRequest: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText("opened 2d ago")).toBeVisible();
    await userEvent.click(canvas.getByRole("link"));
    await expect(args.onOpen).toHaveBeenCalledOnce();
  },
};

export const EverySignal: Story = {
  args: {
    labels: (
      <>
        <LabelBadge name="bug" color="d73a4a" />
        <LabelBadge name="desktop" color="7057ff" />
        <LabelBadge name="design" color="0e8a16" />
      </>
    ),
    moreLabels: 2,
    mission: (
      <MissionSignalView
        count={1}
        working="Dev is working"
        agentIcon={<AgentAvatar avatar="chef" className="size-4" />}
      />
    ),
    review: "changes-requested",
    checks: "failure",
    conflicting: true,
    comments: 12,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Dev is working")).toBeVisible();
    await expect(canvas.getByText("Conflicts")).toBeVisible();
    await expect(canvas.getByText("+2")).toBeVisible();
  },
};

export const Approved: Story = {
  args: {
    review: "approved",
    checks: "success",
    comments: 1,
    mission: <MissionSignalView count={2} />,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Has 2 missions")).toBeInTheDocument();
  },
};

export const MissionWithoutAgent: Story = {
  args: { mission: <MissionSignalView count={1} working="Working" />, checks: "pending" },
};

export const Draft: Story = {
  args: { stateLabel: "Draft pull request", draft: true, author: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("draft opened 2d ago")).toBeVisible();
  },
};

export const Merged: Story = { args: { stateLabel: "Merged pull request", state: "merged" } };

export const ClosedRequest: Story = {
  args: { stateLabel: "Closed pull request", state: "closed" },
};

export const Issue: Story = {
  args: {
    itemId: "gitlab:gitlab.com:kitchen/api:issue:7",
    title: "The timer keeps running after a step ends",
    stateLabel: "Open issue",
    kind: "issue",
    provider: "gitlab",
    reference: "kitchen/api#7",
  },
};
