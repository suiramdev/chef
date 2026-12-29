import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { StyleSheet, View } from "react-native";
import { expect, fn, screen } from "storybook/test";

import {
  BranchSheetView,
  BranchView,
  ChangedFileView,
  ChangeRequestView,
  ChangeSectionView,
  ChangesStatusView,
  CommitSheetView,
  DiscardView,
  MissionChangesView,
  NoWorkspaceView,
  RepositoryChangesView,
} from "../../src/mission/changes-view";
import { Chip } from "../../src/ui/controls";

const sync = fn();
const stageAll = fn();
const unstage = fn();
const write = fn();
const amend = fn();
const commit = fn();
const run = fn();
const discard = fn();

const styles = StyleSheet.create({ phone: { height: 640 } });

const meta = {
  title: "Mission/Changes",
  component: RepositoryChangesView,
  args: {
    refreshing: false,
    onRefresh: fn(),
    onCommit: fn(),
    branch: (
      <BranchView
        name="fix-scaling-test"
        state="2 to push"
        sync="Push 2"
        onSync={sync}
        onMore={fn()}
      />
    ),
    children: (
      <>
        <ChangeSectionView title="Staged" count={1} action="Unstage all" onAll={fn()}>
          <ChangedFileView
            path="src/pool.ts"
            status="modified"
            staged
            additions={4}
            deletions={1}
            onOpen={fn()}
            onToggle={unstage}
          />
        </ChangeSectionView>
        <ChangeSectionView title="Not staged" count={3} action="Stage all" onAll={stageAll}>
          <ChangedFileView
            path="tests/pool.test.ts"
            status="untracked"
            staged={false}
            onOpen={fn()}
            onToggle={fn()}
          />
          <ChangedFileView
            path="notes.md"
            status="deleted"
            staged={false}
            onOpen={fn()}
            onToggle={fn()}
          />
          <ChangedFileView
            path="bun.lock"
            status="conflicted"
            staged={false}
            onOpen={fn()}
            onToggle={fn()}
          />
        </ChangeSectionView>
      </>
    ),
  },
  decorators: [
    (Story) => (
      <View style={styles.phone}>
        <Story />
      </View>
    ),
  ],
} satisfies Meta<typeof RepositoryChangesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Changes: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Push 2" }));
    await expect(sync).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Stage all" }));
    await expect(stageAll).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("checkbox", { name: "Unstage pool.ts" }));
    await expect(unstage).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Commit" }));
    await expect(args.onCommit).toHaveBeenCalled();
  },
};

export const WithPullRequest: Story = {
  args: {
    request: (
      <ChangeRequestView
        heading="Pull request"
        title="Limit the worker pool"
        detail="#128, open"
        opens
        onOpen={fn()}
      />
    ),
  },
};

export const Clean: Story = {
  args: {
    branch: (
      <BranchView name="main" state="Not published" sync="Publish" onSync={fn()} onMore={fn()} />
    ),
    empty: true,
    commitDisabled: true,
    children: undefined,
    request: (
      <ChangeRequestView
        heading="Pull request"
        title="Create a pull request"
        detail="Publish the branch first"
        dim
        opens
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Commit" })).toBeDisabled();
  },
};

export const ReadOnly: Story = {
  args: {
    branch: <BranchView name="main" state="Up to date" onSync={fn()} />,
    readOnly: "no-access",
    onCommit: undefined,
    request: (
      <ChangeRequestView
        heading="Pull request"
        icon="warning"
        title="Pull requests unavailable"
        detail="Sign in to GitHub on Studio."
      />
    ),
    children: (
      <ChangeSectionView title="Changes" count={1} action="Stage all">
        <ChangedFileView path="src/pool.ts" status="modified" staged={false} onOpen={fn()} />
      </ChangeSectionView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("checkbox")).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Branch actions" })).toBeNull();
  },
};

export const SeveralRepositories: Story = {
  render: (args) => (
    <MissionChangesView
      choices={
        <>
          <Chip label="chef" active onPress={fn()} />
          <Chip label="chef-catalog" onPress={fn()} />
        </>
      }
    >
      <RepositoryChangesView {...args} />
    </MissionChangesView>
  ),
};

export const Loading: Story = { render: () => <ChangesStatusView onRetry={fn()} /> };

export const Failed: Story = {
  render: () => <ChangesStatusView error="Git isn’t installed on Studio." onRetry={fn()} />,
};

export const NoWorkspace: Story = { render: () => <NoWorkspaceView /> };

export const Commit: Story = {
  render: () => (
    <CommitSheetView
      open
      count={3}
      message="Limit the worker pool"
      push
      amend={false}
      canPush
      lastCommit="Add the scaling test"
      everything
      onMessage={fn()}
      onWrite={write}
      onPush={fn()}
      onAmend={amend}
      onCommit={commit}
      onClose={fn()}
    />
  ),
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Write the message" }));
    await expect(write).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("switch", { name: "Amend last commit" }));
    await expect(amend).toHaveBeenCalledWith(true);
    await userEvent.click(screen.getByRole("button", { name: "Commit and push" }));
    await expect(commit).toHaveBeenCalled();
  },
};

export const Amend: Story = {
  render: () => (
    <CommitSheetView
      open
      count={1}
      message="Limit the worker pool to four workers so that the scaling test passes on slow computers"
      push
      amend
      canPush
      lastCommit="Limit the worker pool"
      writing
      onMessage={fn()}
      onWrite={fn()}
      onPush={fn()}
      onAmend={fn()}
      onCommit={fn()}
      onClose={fn()}
    />
  ),
};

export const BranchActions: Story = {
  render: () => (
    <BranchSheetView
      open
      name="fix-scaling-test"
      ahead={2}
      behind={0}
      discardable={3}
      onSync={run}
      onDiscard={discard}
      onClose={fn()}
    />
  ),
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Fetch" }));
    await expect(run).toHaveBeenCalledWith("fetch");
    await userEvent.click(screen.getByRole("button", { name: /Discard all changes/ }));
    await expect(discard).toHaveBeenCalled();
  },
};

export const Pulling: Story = {
  render: () => (
    <BranchSheetView
      open
      name="main"
      ahead={0}
      behind={3}
      discardable={0}
      running="pull"
      busy
      onSync={fn()}
      onDiscard={fn()}
      onClose={fn()}
    />
  ),
};

export const Discard: Story = {
  render: () => <DiscardView open count={3} onDiscard={discard} onClose={fn()} />,
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Discard 3 changes" }));
    await expect(discard).toHaveBeenCalled();
  },
};
