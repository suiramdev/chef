import { IconCheck } from "@pixilui/icons/react/check";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  MissionHoverCardView,
  PullRequestStateView,
  WorkspaceRowView,
} from "../../src/renderer/app/MissionHoverCardView";
import {
  MissionBadgesView,
  MissionBadgeView,
} from "../../src/renderer/shared/plugins/MissionBadgesView";

const meta = {
  title: "App/Mission hover card",
  component: MissionHoverCardView,
  subcomponents: { WorkspaceRowView, PullRequestStateView },
  decorators: [
    (Story) => (
      <div className="w-72 text-sm">
        <Story />
      </div>
    ),
  ],
  args: { name: "Fix the sidebar scroll", state: "idle", elapsed: "3h" },
} satisfies Meta<typeof MissionHoverCardView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NoWorkspace: Story = {};

export const Working: Story = {
  args: {
    state: "busy",
    elapsed: "now",
    ownerName: "Dev",
    ownerAvatar: "triangle-ff8a00-round",
    children: (
      <>
        <li>
          <WorkspaceRowView
            repository="chef"
            branch="fix/sidebar-scroll"
            url="https://github.com/suiramdev/chef/pull/214"
            pullRequest={
              <PullRequestStateView reference="#214" state="open" mergeable="mergeable" />
            }
          />
        </li>
        <li>
          <WorkspaceRowView repository="chef-catalog" branch="fix/sidebar-scroll" />
        </li>
        <li>
          <WorkspaceRowView repository="website" branch={null} />
        </li>
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /chef #214 open/ })).toHaveAttribute(
      "href",
      "https://github.com/suiramdev/chef/pull/214",
    );

    await expect(canvas.getByText("no PR yet")).toBeVisible();
    await expect(canvas.getByText("Current checkout")).toBeVisible();
  },
};

export const Unread: Story = { args: { state: "unread" } };

export const NeedsApproval: Story = {
  args: {
    state: "attention",
    children: (
      <li>
        <WorkspaceRowView
          repository="chef"
          branch="fix/sidebar-scroll"
          url="https://github.com/suiramdev/chef/pull/214"
          pullRequest={
            <PullRequestStateView reference="#214" state="open" mergeable="conflicting" />
          }
        />
      </li>
    ),
  },
};

export const PluginBadge: Story = {
  args: {
    badges: (
      <MissionBadgesView id="badges">
        <MissionBadgeView
          title="Checks"
          label="Passed"
          icon={<IconCheck aria-hidden="true" className="size-3.5 shrink-0" />}
          tone="success"
        />
      </MissionBadgesView>
    ),
  },
};
