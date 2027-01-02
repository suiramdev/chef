import { IconCheck } from "@pixilui/icons/react/check";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { AgentDetailsView } from "../../../../src/renderer/pages/agent/ui/AgentDetailsView";
import {
  AgentMissionRow,
  AgentMissionsView,
  AgentSidebarView,
  MissionGroupView,
  NoAgentMissions,
} from "../../../../src/renderer/pages/agent/ui/AgentSidebarView";
import {
  MissionBadgesView,
  MissionBadgeView,
} from "../../../../src/renderer/shared/plugins/MissionBadgesView";

const remove = fn();

const meta = {
  title: "Agent/Sidebar",
  component: AgentSidebarView,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="@container relative flex h-160 justify-end">
        <Story />
      </div>
    ),
  ],
  args: {
    id: "agent-sidebar",
    name: "Reviewer",
    title: "Code reviewer",
    avatar: "chef",
    mood: undefined,
    tab: "missions",
    onTabChange: fn(),
    missions: (
      <AgentMissionsView>
        <MissionGroupView title="In progress" count={1}>
          <AgentMissionRow
            missionId="sidebar"
            name="Keep the sidebar in place"
            project="Chef"
            status="In progress"
            finished="just now"
          />
        </MissionGroupView>
        <MissionGroupView title="Completed" count={1}>
          <AgentMissionRow
            missionId="release"
            name="Write the release notes"
            project={undefined}
            status="Completed"
            finished="2h ago"
          />
        </MissionGroupView>
      </AgentMissionsView>
    ),
    activity: <p className="p-4 text-body">No prompts this week.</p>,
    details: (
      <AgentDetailsView
        agentId="reviewer"
        description="Reviews every change before it merges."
        instructions="Start with the riskiest file."
        model="Claude Sonnet"
        effort={null}
        approvals="Follows the mission’s approval mode"
        worksIn="Every Project, and missions outside Projects"
        skills="All installed skills"
        connectors="None"
        added="Mar 4, 2026"
        onDelete={remove}
      />
    ),
  },
} satisfies Meta<typeof AgentSidebarView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Missions: Story = {
  play: async ({ canvas, args }) => {
    await expect(canvas.getByRole("link", { name: "Write the release notes" })).toHaveAttribute(
      "href",
      "/missions/release",
    );

    await expect(canvas.getByText("· 2h ago")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("tab", { name: "Activity" }));
    await expect(args.onTabChange).toHaveBeenCalledWith("activity");
  },
};

export const NoMissions: Story = { args: { missions: <NoAgentMissions name="Reviewer" /> } };

export const Activity: Story = { args: { tab: "activity" } };

export const Details: Story = {
  args: { tab: "details" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Edit agent" })).toBeInTheDocument();
  },
};

export const PluginBadge: Story = {
  args: {
    missions: (
      <AgentMissionsView>
        <MissionGroupView title="Completed" count={1}>
          <AgentMissionRow
            missionId="release"
            name="Write the release notes"
            project="Chef"
            status="Completed"
            finished="2h ago"
            badges={
              <MissionBadgesView id="badges">
                <MissionBadgeView
                  title="Checks"
                  label="Passed"
                  icon={<IconCheck aria-hidden="true" className="size-3.5 shrink-0" />}
                  tone="success"
                />
              </MissionBadgesView>
            }
            badgesId="badges"
          />
        </MissionGroupView>
      </AgentMissionsView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("link", { name: "Write the release notes" }),
    ).toHaveAccessibleDescription("Checks: Passed");
  },
};
