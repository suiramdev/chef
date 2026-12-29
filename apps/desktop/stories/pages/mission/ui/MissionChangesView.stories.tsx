import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { ChangedFileRowView } from "../../../../src/renderer/pages/mission/ui/ChangedFileRowView";
import {
  BranchCardView,
  CommitBoxView,
} from "../../../../src/renderer/pages/mission/ui/git-panel-parts-view";
import {
  ChangedFileGroupView,
  ChangedFilesView,
  ChangesErrorView,
  MissionChangesView,
  NoChangesView,
  NoWorkspaceChangesView,
  OnlyWorkspaceView,
  OpeningChangesView,
  RefreshChangesView,
  WorkspaceChangesView,
  WorkspaceTabPanelView,
  WorkspaceTabsView,
  WorkspaceTabView,
} from "../../../../src/renderer/pages/mission/ui/MissionChangesView";

const onOpenChange = fn();
const onStage = fn();
const onUnstage = fn();
const onDiscard = fn();
const onRefresh = fn();
const onRetry = fn();
const onAction = fn();
const onExpandAll = fn();
const onCollapseAll = fn();
const onTab = fn();

const meta = {
  title: "Mission/Changes",
  component: MissionChangesView,
  decorators: [
    (Story) => (
      <div className="flex h-160 w-xl flex-col border">
        <Story />
      </div>
    ),
  ],
  args: {
    children: <NoWorkspaceChangesView />,
  },
} satisfies Meta<typeof MissionChangesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NoWorkspace: Story = {};

export const Changes: Story = {
  args: {
    children: (
      <OnlyWorkspaceView>
        <WorkspaceChangesView
          busy={false}
          reading={false}
          loading={false}
          announcement=""
          footer={
            <>
              <BranchCardView
                name="dark-mode"
                upstream="origin/dark-mode"
                publishable
                ahead={1}
                behind={0}
                disabled={false}
                refresh={<RefreshChangesView disabled={false} onRefresh={onRefresh} />}
                onAction={onAction}
              />
              <CommitBoxView
                message="Add dark mode"
                staged={1}
                unstaged={2}
                canPush
                canAmend
                disabled={false}
                onMessageChange={onAction}
                onCommit={onAction}
                onGenerate={onAction}
                onStop={onAction}
              />
            </>
          }
        >
          <ChangedFilesView
            many
            canExpand
            canCollapse={false}
            onExpandAll={onExpandAll}
            onCollapseAll={onCollapseAll}
          >
            <ChangedFileGroupView
              staged
              count={1}
              onStageAll={onStage}
              onUnstageAll={onUnstage}
              onDiscardAll={onDiscard}
            >
              <ChangedFileRowView
                path="src/theme.ts"
                status="added"
                staged
                additions={24}
                deletions={0}
                open={false}
                onOpenChange={onOpenChange}
                onStage={onStage}
                onUnstage={onUnstage}
                onDiscard={onDiscard}
              />
            </ChangedFileGroupView>
            <ChangedFileGroupView
              staged={false}
              count={2}
              discardable
              onStageAll={onStage}
              onUnstageAll={onUnstage}
              onDiscardAll={onDiscard}
            >
              <ChangedFileRowView
                path="src/App.tsx"
                status="modified"
                staged={false}
                additions={6}
                deletions={2}
                open={false}
                onOpenChange={onOpenChange}
                onStage={onStage}
                onUnstage={onUnstage}
                onDiscard={onDiscard}
              />
              <ChangedFileRowView
                path="notes.md"
                status="untracked"
                staged={false}
                additions={3}
                deletions={0}
                open={false}
                onOpenChange={onOpenChange}
                onStage={onStage}
                onUnstage={onUnstage}
                onDiscard={onDiscard}
              />
            </ChangedFileGroupView>
          </ChangedFilesView>
        </WorkspaceChangesView>
      </OnlyWorkspaceView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "Staged files" })).toBeVisible();
    await expect(canvas.getByRole("region", { name: "Working tree files" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Unstage all" }));
    await expect(onUnstage).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Stage all" }));
    await expect(onStage).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Discard all" }));
    await expect(onDiscard).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Expand all" }));
    await expect(onExpandAll).toHaveBeenCalledOnce();
    await expect(canvas.getByRole("button", { name: "Collapse all" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Refresh changes" }));
    await expect(onRefresh).toHaveBeenCalledOnce();
  },
};

export const ReadOnly: Story = {
  args: {
    children: (
      <OnlyWorkspaceView>
        <WorkspaceChangesView busy={false} reading={false} loading={false} announcement="">
          <ChangedFilesView
            many={false}
            canExpand
            canCollapse={false}
            onExpandAll={onExpandAll}
            onCollapseAll={onCollapseAll}
          >
            <ChangedFileGroupView
              staged={false}
              count={1}
              readOnly
              onStageAll={onStage}
              onUnstageAll={onUnstage}
              onDiscardAll={onDiscard}
            >
              <ChangedFileRowView
                path="src/App.tsx"
                status="modified"
                staged={false}
                additions={6}
                deletions={2}
                open={false}
                readOnly
                onOpenChange={onOpenChange}
                onStage={onStage}
                onUnstage={onUnstage}
                onDiscard={onDiscard}
              />
            </ChangedFileGroupView>
          </ChangedFilesView>
        </WorkspaceChangesView>
      </OnlyWorkspaceView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: "Stage all" })).toBeNull();
    await expect(canvas.queryByRole("contentinfo")).toBeNull();
  },
};

export const NoChanges: Story = {
  args: {
    children: (
      <OnlyWorkspaceView>
        <WorkspaceChangesView busy={false} reading={false} loading={false} announcement="">
          <NoChangesView />
        </WorkspaceChangesView>
      </OnlyWorkspaceView>
    ),
  },
};

export const Opening: Story = {
  args: {
    children: (
      <OnlyWorkspaceView>
        <OpeningChangesView />
      </OnlyWorkspaceView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Opening changes…");
  },
};

export const OpeningFailed: Story = {
  args: {
    children: (
      <OnlyWorkspaceView>
        <OpeningChangesView error="This workspace no longer exists." />
      </OnlyWorkspaceView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("This workspace no longer exists.");
  },
};

export const Reading: Story = {
  args: {
    children: (
      <OnlyWorkspaceView>
        <WorkspaceChangesView busy reading loading announcement="" />
      </OnlyWorkspaceView>
    ),
  },
};

export const ReadingFailed: Story = {
  args: {
    children: (
      <OnlyWorkspaceView>
        <WorkspaceChangesView busy={false} reading={false} loading={false} announcement="">
          <ChangesErrorView message="Git isn't installed." disabled={false} onRefresh={onRetry} />
        </WorkspaceChangesView>
      </OnlyWorkspaceView>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Refresh changes" }));
    await expect(onRetry).toHaveBeenCalledOnce();
  },
};

export const ActionFailed: Story = {
  args: {
    children: (
      <OnlyWorkspaceView>
        <WorkspaceChangesView
          busy={false}
          reading={false}
          loading={false}
          announcement=""
          actionError="The remote refused this push."
          selectionError="Chef couldn't remember the open file."
        >
          <NoChangesView />
        </WorkspaceChangesView>
      </OnlyWorkspaceView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("alert")).toHaveLength(2);
  },
};

export const SeveralWorkspaces: Story = {
  args: {
    children: (
      <WorkspaceTabsView
        value="app"
        onValueChange={onTab}
        tabs={
          <>
            <WorkspaceTabView value="app" name="app" count={3} />
            <WorkspaceTabView value="docs" name="docs" count={0} />
          </>
        }
      >
        <WorkspaceTabPanelView value="app">
          <WorkspaceChangesView
            name="app"
            busy={false}
            reading={false}
            loading={false}
            announcement=""
          >
            <NoChangesView />
          </WorkspaceChangesView>
        </WorkspaceTabPanelView>
        <WorkspaceTabPanelView value="docs">
          <OpeningChangesView name="docs" />
        </WorkspaceTabPanelView>
      </WorkspaceTabsView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "app changes" })).toBeVisible();
    await userEvent.click(canvas.getByRole("tab", { name: "docs" }));
    await expect(onTab.mock.lastCall?.[0]).toBe("docs");
  },
};
