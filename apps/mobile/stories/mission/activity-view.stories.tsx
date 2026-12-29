import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  MissionActivityView,
  NoActivityView,
  RunRowView,
  StartedMissionView,
  WorkSectionView,
} from "../../src/mission/activity-view";

const openMission = fn();
const openRun = fn();

const meta = {
  title: "Mission/Activity",
  component: MissionActivityView,
  args: {
    children: (
      <>
        <WorkSectionView title="Started missions" count={2}>
          <StartedMissionView name="Update the docs" status="completed" onOpen={openMission} />
          <StartedMissionView />
        </WorkSectionView>
        <WorkSectionView title="Sub-agents" count={2}>
          <RunRowView kind="subagent" title="Read the tests" status="running" onOpen={openRun} />
          <RunRowView kind="subagent" title="Find the callers" status="failed" onOpen={fn()} />
        </WorkSectionView>
        <WorkSectionView title="Delegated missions" count={1}>
          <RunRowView
            kind="handoff"
            title="Review the change"
            status="awaiting-approval"
            onOpen={fn()}
          />
        </WorkSectionView>
      </>
    ),
  },
} satisfies Meta<typeof MissionActivityView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const HandedOff: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Update the docs/ }));
    await expect(openMission).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: /Read the tests/ }));
    await expect(openRun).toHaveBeenCalled();
    await expect(canvas.queryByRole("button", { name: /Deleted mission/ })).toBeNull();
  },
};

export const Nothing: Story = { render: () => <NoActivityView /> };
