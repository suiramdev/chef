import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { expect, fn, screen } from "storybook/test";

import {
  BulkActionView,
  EmptySectionView,
  MissionOptionsSheet,
  MissionSectionHeaderView,
  MissionsView,
  NoMissionsView,
  ServerChipsView,
  ServerChipView,
  ServerProblemView,
} from "../../../src/screens/tabs/index-view";
import { MissionRowView } from "../../../src/ui/mission-row-view";
import { ProjectIconView } from "../../../src/ui/project-icon-view";

const newInRecipes = fn();
const retry = fn();
const archive = fn();
const group = fn();

const meta = {
  title: "Screens/Missions",
  component: MissionsView,
  args: {
    selected: null,
    onOptions: fn(),
    onDone: fn(),
    onNew: fn(),
    children: (
      <View style={{ height: 480 }}>
        <MissionSectionHeaderView
          title="Recipes"
          count={2}
          icon={<ProjectIconView forge="github" />}
          onNew={newInRecipes}
        />
        <MissionRowView
          name="Fix the scaling test"
          meta="Waiting for you"
          time="2m"
          status="attention"
          nested
          onPress={fn()}
          onLongPress={fn()}
        />
        <MissionRowView
          name="Import recipes from a link"
          meta="Ready"
          time="1h"
          status="busy"
          pullRequest="open"
          nested
          onPress={fn()}
          onLongPress={fn()}
        />
        <MissionSectionHeaderView
          title="Website"
          count={0}
          icon={<ProjectIconView empty />}
          onNew={fn()}
        />
        <EmptySectionView />
      </View>
    ),
  },
} satisfies Meta<typeof MissionsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ByProject: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "New mission in Recipes" }));
    await expect(newInRecipes).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "New mission" }));
    await expect(args.onNew).toHaveBeenCalled();
  },
};

export const SeveralServers: Story = {
  args: {
    children: (
      <View style={{ height: 420 }}>
        <ServerChipsView all onAll={fn()}>
          <ServerChipView name="Studio" connected active={false} onPress={fn()} />
          <ServerChipView name="Laptop" connected={false} active={false} onPress={fn()} />
        </ServerChipsView>
        <ServerProblemView
          title="Laptop is offline"
          detail="Its missions show as they were when it was last connected."
          action="Try again"
          onAction={retry}
        />
        <MissionSectionHeaderView
          title="Recipes"
          count={1}
          icon={<ProjectIconView forge="github" />}
          server="Studio"
          onNew={fn()}
        />
        <MissionRowView
          name="Fix the scaling test"
          meta="Ready"
          time="2m"
          status="unread"
          nested
          onPress={fn()}
        />
      </View>
    ),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(retry).toHaveBeenCalled();
  },
};

export const NoMissions: Story = {
  args: { onNew: undefined, children: <NoMissionsView onNew={fn()} /> },
};

export const Selecting: Story = {
  args: {
    selected: 1,
    children: (
      <>
        <MissionSectionHeaderView title="Today" count={2} />
        <MissionRowView
          name="Fix the scaling test"
          meta="Recipes"
          time="2m"
          status="idle"
          selected
          onPress={fn()}
        />
        <MissionRowView
          name="Import recipes from a link"
          meta="Recipes"
          time="1h"
          status="idle"
          selected={false}
          onPress={fn()}
        />
      </>
    ),
    bulk: (
      <>
        <BulkActionView icon="message-done" label="Mark read" disabled={false} onPress={fn()} />
        <BulkActionView icon="handoff" label="Hand off" disabled onPress={fn()} />
        <BulkActionView icon="archive" label="Archive" disabled={false} onPress={archive} />
        <BulkActionView icon="delete" label="Delete" disabled={false} onPress={fn()} />
      </>
    ),
  },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Archive" }));
    await expect(archive).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Done" }));
    await expect(args.onDone).toHaveBeenCalled();
  },
};

export const Options: Story = {
  args: {
    sheets: (
      <MissionOptionsSheet
        open
        grouping="project"
        onClose={fn()}
        onNew={fn()}
        onAddProject={fn()}
        onSelect={fn()}
        onArchived={fn()}
        onGrouping={group}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Activity" }));
    await expect(group).toHaveBeenCalledWith("activity");
  },
};
