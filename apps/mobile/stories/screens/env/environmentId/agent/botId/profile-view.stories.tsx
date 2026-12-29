import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  ActivityStatusView,
  AgentDetailsView,
  AgentMissionsView,
  AgentProfileView,
  DeleteAgentView,
  MissingProfileView,
  NoAgentMissionsView,
} from "../../../../../../src/screens/env/environmentId/agent/botId/profile-view";
import { AvatarView } from "../../../../../../src/ui/avatar-view";
import { MissionRowView } from "../../../../../../src/ui/mission-row-view";

const memory = fn();
const askDelete = fn();
const remove = fn();

const meta = {
  title: "Screens/Agent/Profile",
  component: AgentProfileView,
  args: {
    name: "Bug Fixer",
    title: "Finds out why it breaks",
    avatar: <AvatarView avatar="fox" size={88} />,
    part: "missions",
    onPart: fn(),
    onEdit: fn(),
    children: (
      <>
        <AgentMissionsView title="In progress" count={1}>
          <MissionRowView
            name="Fix the scaling test"
            meta="chef"
            time="2m"
            status="busy"
            onPress={fn()}
          />
        </AgentMissionsView>
        <AgentMissionsView title="Completed" count={1}>
          <MissionRowView
            name="Find the memory leak"
            meta="chef"
            time="3d"
            status="idle"
            onPress={fn()}
          />
        </AgentMissionsView>
      </>
    ),
  },
} satisfies Meta<typeof AgentProfileView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Missions: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit Bug Fixer" }));
    await expect(args.onEdit).toHaveBeenCalled();
    await userEvent.click(canvas.getByText("Details"));
    await expect(args.onPart).toHaveBeenCalledWith("details");
  },
};

export const NoMissions: Story = { args: { children: <NoAgentMissionsView name="Bug Fixer" /> } };

export const LoadingActivity: Story = {
  args: { part: "activity", children: <ActivityStatusView onRetry={fn()} /> },
};

export const ActivityFailed: Story = {
  args: {
    part: "activity",
    children: <ActivityStatusView error="Studio didn’t answer." onRetry={fn()} />,
  },
};

export const Details: Story = {
  args: {
    part: "details",
    children: (
      <AgentDetailsView
        description="Reproduces a bug, then fixes its cause."
        instructions="Write a failing test before the fix."
        model="Claude Opus 5.5, High"
        approvals="ask"
        where="chef, chef-catalog"
        skills="3"
        connectors="linear, sentry"
        onMemory={memory}
        onDelete={askDelete}
      />
    ),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Memory" }));
    await expect(memory).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Delete agent" }));
    await expect(askDelete).toHaveBeenCalled();
  },
};

export const ReadOnlyDetails: Story = {
  args: {
    part: "details",
    onEdit: undefined,
    children: (
      <AgentDetailsView
        description=""
        instructions=""
        model="Default"
        approvals="follow"
        where="All projects"
        skills="All"
        connectors=""
        onMemory={fn()}
      />
    ),
  },
};

export const Deleting: Story = {
  args: { sheet: <DeleteAgentView open name="Bug Fixer" onDelete={remove} onClose={fn()} /> },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Delete agent" }));
    await expect(remove).toHaveBeenCalled();
  },
};

export const Missing: Story = { render: () => <MissingProfileView /> };
