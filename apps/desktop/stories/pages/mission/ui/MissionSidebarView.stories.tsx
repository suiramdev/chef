import { IconAgentTeam } from "@pixilui/icons/react/agent-team";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  ActivityListView,
  ActivitySectionView,
  CountedTabView,
  DelegationDetailView,
  DelegationItemView,
  MissionSidebarView,
  MissionTabPanelView,
  NoActivityView,
  NoTerminalView,
  PluginTabContentView,
  PluginTabFailureView,
  PullRequestCardsView,
  PullRequestDetailView,
  PullRequestWatchBarView,
  StartedMissionItemView,
  TerminalPanelView,
  TerminalToggleView,
  TerminalWorkspaceSelectView,
} from "../../../../src/renderer/pages/mission/ui/MissionSidebarView";
import { AgentAvatar } from "../../../../src/renderer/shared/ui/agent-avatar";

const openDelegation = fn();
const toggleTerminal = fn();
const backToActivity = fn();
const chooseWorkspace = fn();

const meta = {
  title: "Mission/Sidebar",
  component: MissionSidebarView,
  subcomponents: {
    ActivityListView,
    ActivitySectionView,
    CountedTabView,
    DelegationDetailView,
    DelegationItemView,
    MissionTabPanelView,
    NoActivityView,
    NoTerminalView,
    PluginTabContentView,
    PluginTabFailureView,
    PullRequestCardsView,
    PullRequestDetailView,
    PullRequestWatchBarView,
    StartedMissionItemView,
    TerminalPanelView,
    TerminalToggleView,
    TerminalWorkspaceSelectView,
  },
  decorators: [
    (Story) => (
      <div className="relative flex h-128 w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    id: "mission-sidebar",
    shown: "activity",
    tabs: (
      <>
        <CountedTabView value="activity" title="Activity" count={2} />
        <CountedTabView value="changes" title="Changes" count={undefined} />
      </>
    ),
    terminalToggle: (
      <TerminalToggleView open={false} focused={false} onOpenChange={toggleTerminal} />
    ),
    children: (
      <MissionTabPanelView value="activity">
        <ActivityListView>
          <ActivitySectionView title="Started missions" count={1} Icon={IconGitFork}>
            <StartedMissionItemView
              missionId="windows-scroll"
              name="Check the scroll on Windows"
              status="In progress"
              avatar={<AgentAvatar avatar="toque-fba634-crown" className="size-4 shrink-0" />}
            />
          </ActivitySectionView>
          <ActivitySectionView title="Sub-agents" count={1} Icon={IconAgentTeam}>
            <DelegationItemView
              noun="Sub-agent"
              mission="Find where the scroll position resets"
              status="Done"
              onOpen={openDelegation}
            />
          </ActivitySectionView>
        </ActivityListView>
      </MissionTabPanelView>
    ),
    onTabChange: fn(),
  },
} satisfies Meta<typeof MissionSidebarView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Activity: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("link", { name: /Check the scroll on Windows/ })).toHaveAttribute(
      "href",
      "/missions/windows-scroll",
    );

    await userEvent.click(canvas.getByRole("button", { name: /Sub-agent/ }));
    await expect(openDelegation).toHaveBeenCalledOnce();

    await userEvent.click(canvas.getByRole("button", { name: "Terminal" }));
    await expect(toggleTerminal).toHaveBeenCalledWith(true);

    await userEvent.click(canvas.getByRole("tab", { name: "Changes" }));
    await expect(args.onTabChange).toHaveBeenCalledWith("changes");
  },
};

export const StartedMissionWithBadge: Story = {
  args: {
    children: (
      <MissionTabPanelView value="activity">
        <ActivityListView>
          <ActivitySectionView title="Started missions" count={1} Icon={IconGitFork}>
            <StartedMissionItemView
              missionId="windows-scroll"
              name="Check the scroll on Windows"
              status="In progress"
              badges={
                <span className="text-caption text-muted-foreground">Time spent: 2 h 10 min</span>
              }
            />
          </ActivitySectionView>
        </ActivityListView>
      </MissionTabPanelView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /Time spent: 2 h 10 min/ })).toBeInTheDocument();
  },
};

export const NoActivity: Story = {
  args: {
    children: (
      <MissionTabPanelView value="activity">
        <NoActivityView />
      </MissionTabPanelView>
    ),
  },
};

export const SubAgent: Story = {
  args: {
    children: (
      <MissionTabPanelView value="activity">
        <DelegationDetailView
          subagent
          mission="Find where the scroll position resets"
          status="Done"
          onBack={backToActivity}
        >
          <p className="text-body">The list remounts when a mission is archived.</p>
        </DelegationDetailView>
      </MissionTabPanelView>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Back to Activity" }));
    await expect(backToActivity).toHaveBeenCalledOnce();
  },
};

export const PullRequest: Story = {
  args: {
    shown: "changes",
    children: (
      <MissionTabPanelView value="changes">
        <PullRequestDetailView request="Pull request" onBack={fn()}>
          <p className="p-3 text-body">Keep the sidebar scroll</p>
        </PullRequestDetailView>
      </MissionTabPanelView>
    ),
  },
};

export const Changes: Story = {
  args: {
    shown: "changes",
    children: (
      <MissionTabPanelView value="changes">
        <PullRequestCardsView>
          <p className="text-body">Keep the sidebar scroll</p>
        </PullRequestCardsView>
        <PullRequestWatchBarView>
          <p className="text-caption">Watching pull requests</p>
        </PullRequestWatchBarView>
      </MissionTabPanelView>
    ),
  },
};

export const PluginTab: Story = {
  args: {
    children: (
      <MissionTabPanelView value="activity">
        <PluginTabContentView>
          <p className="p-3 text-body">2 h 10 min tracked</p>
        </PluginTabContentView>
      </MissionTabPanelView>
    ),
  },
};

export const PluginTabStopped: Story = {
  args: {
    children: (
      <MissionTabPanelView value="activity">
        <PluginTabFailureView title="Time" pluginName="Time tracker" />
      </MissionTabPanelView>
    ),
  },
};

export const Terminal: Story = {
  args: {
    terminalToggle: undefined,
    terminal: (
      <TerminalPanelView
        focused
        onClose={fn()}
        workspaces={
          <TerminalWorkspaceSelectView
            value={null}
            repositoryIds={["chef", "chef-catalog"]}
            nameOf={(repository) => repository}
            onChoose={chooseWorkspace}
          />
        }
      >
        <NoTerminalView prepared />
      </TerminalPanelView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Terminal" })).toHaveFocus();
    await userEvent.click(canvas.getByRole("combobox", { name: "Workspace for Terminal" }));
    await userEvent.click(await screen.findByRole("option", { name: "chef-catalog" }));
    await expect(chooseWorkspace).toHaveBeenCalledWith("chef-catalog");
  },
};

export const TerminalWithoutWorkspace: Story = {
  args: {
    terminalToggle: undefined,
    terminal: (
      <TerminalPanelView focused={false} onClose={fn()}>
        <NoTerminalView prepared={false} />
      </TerminalPanelView>
    ),
  },
};
