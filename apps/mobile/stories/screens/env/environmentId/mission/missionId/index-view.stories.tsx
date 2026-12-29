import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { StyleSheet, View } from "react-native";
import { expect, fn, screen } from "storybook/test";

import {
  ConnectionBannerView,
  FindBarView,
  MissingMissionScreenView,
  MissingMissionView,
  MissionBarView,
  MissionDetailsView,
  MissionScreenView,
  WorkspaceDetailsView,
} from "../../../../../../src/screens/env/environmentId/mission/missionId/index-view";
import { Txt } from "../../../../../../src/ui/text";
import { MessageView } from "../../../../../../src/ui/transcript-view";

const details = fn();
const view = fn();
const menu = fn();
const find = fn();
const closeFind = fn();
const retry = fn();
const cost = fn();
const watch = fn();
const back = fn();

const styles = StyleSheet.create({ phone: { height: 520 } });

const bar = (
  <MissionBarView
    title="Fix the scaling test"
    subtitle="chef · 3 changed files"
    view="Chat"
    onDetails={details}
    onView={view}
    onMenu={menu}
  />
);

const meta = {
  title: "Screens/Mission/Mission",
  component: MissionScreenView,
  args: {
    bar,
    children: (
      <MessageView mine label="You: Fix the scaling test" onHold={fn()}>
        <Txt>Fix the scaling test</Txt>
      </MessageView>
    ),
  },
  decorators: [
    (Story) => (
      <View style={styles.phone}>
        <Story />
      </View>
    ),
  ],
} satisfies Meta<typeof MissionScreenView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Connected: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("Fix the scaling test", { selector: "[role=button]" }));
    await expect(details).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "View: Chat" }));
    await expect(view).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Mission actions" }));
    await expect(menu).toHaveBeenCalled();
  },
};

export const Finding: Story = {
  args: { bar: <FindBarView query="" onQuery={find} onClose={closeFind} /> },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByPlaceholderText("Find in conversation")).toHaveFocus();
    await userEvent.keyboard("t");
    await expect(find).toHaveBeenCalledWith("t");
    await userEvent.click(canvas.getByRole("button", { name: "Close search" }));
    await expect(closeFind).toHaveBeenCalled();
  },
};

export const Reconnecting: Story = { args: { banner: <ConnectionBannerView connecting /> } };

export const ConnectionLost: Story = {
  args: { banner: <ConnectionBannerView connecting={false} onRetry={retry} /> },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(retry).toHaveBeenCalled();
  },
};

export const Details: Story = {
  args: {
    sheets: (
      <MissionDetailsView
        open
        title="Fix the scaling test"
        owner="Bug Fixer"
        model="Claude Opus 5.5, High"
        number={42}
        parent="Speed up the tests"
        server="Studio"
        lastActivity="March 4, 2026 at 10:12"
        cost="$1.24"
        watch="Default, on"
        onOwner={fn()}
        onCost={cost}
        onWatch={watch}
        onClose={fn()}
      >
        <WorkspaceDetailsView
          name="chef"
          branch="fix-scaling-test"
          worktree
          into="main"
          path="~/worktrees/fix-scaling-test/chef"
          onCopy={fn()}
        />
      </MissionDetailsView>
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: /Cost/ }));
    await expect(cost).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /Watch/ }));
    await expect(watch).toHaveBeenCalled();
  },
};

export const DetailsWithoutProject: Story = {
  args: {
    sheets: (
      <MissionDetailsView
        open
        title="Compare two libraries"
        owner="Chef"
        model="Claude Opus 5.5"
        server="Studio"
        lastActivity="March 4, 2026 at 10:12"
        cost="Not reported"
        onCost={fn()}
        onClose={fn()}
      />
    ),
  },
};

export const ServerOffline: Story = {
  render: () => (
    <MissingMissionScreenView>
      <MissingMissionView reason="offline" server="Studio" onRetry={fn()} onBack={fn()} />
    </MissingMissionScreenView>
  ),
};

export const Connecting: Story = {
  render: () => (
    <MissingMissionScreenView>
      <MissingMissionView reason="connecting" server="Studio" onRetry={fn()} onBack={fn()} />
    </MissingMissionScreenView>
  ),
};

export const NotFound: Story = {
  render: () => (
    <MissingMissionScreenView>
      <MissionBarView title="Mission" onView={fn()} onMenu={fn()} />
      <MissingMissionView reason="not-found" onRetry={fn()} onBack={back} />
    </MissingMissionScreenView>
  ),
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByRole("button", { name: "Mission actions" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Back to missions" }));
    await expect(back).toHaveBeenCalled();
  },
};
