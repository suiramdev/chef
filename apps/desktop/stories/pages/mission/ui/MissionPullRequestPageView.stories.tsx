import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { ForgeBadge } from "../../../../src/renderer/entities/repository";
import {
  MergeStatusView,
  MissingPullRequestView,
  MissionPullRequestPageView,
  NoRepositoryWorkspaceView,
  PullRequestDetailsView,
  PullRequestEntryView,
  PullRequestsErrorView,
  PullRequestsLoadingView,
  RefreshPullRequestView,
} from "../../../../src/renderer/pages/mission/ui/MissionPullRequestPageView";
import {
  CheckRowView,
  ChecksListView,
  ChecksSummaryView,
  QuickPromptButtonView,
  WorkspaceStatusMessageView,
} from "../../../../src/renderer/pages/mission/ui/pull-request-parts-view";

const onRefresh = fn();
const onFix = fn();
const onCreate = fn();
const onRetry = fn();

const meta = {
  title: "Mission/Pull request page",
  component: MissionPullRequestPageView,
  decorators: [
    (Story) => (
      <div className="flex h-160 w-3xl flex-col">
        <Story />
      </div>
    ),
  ],
  args: {
    subject: "Pull request",
    forge: "GitHub",
    loading: false,
    children: null,
  },
} satisfies Meta<typeof MissionPullRequestPageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  args: {
    children: (
      <PullRequestEntryView>
        <PullRequestDetailsView
          subject="Pull request"
          reference="#42"
          forge="GitHub"
          badge={<ForgeBadge provider="github" />}
          state="open"
          title="Add dark mode"
          url="https://github.com/chef/app/pull/42"
          body={"Follows the **system setting**.\n\n- Light\n- Dark"}
          repository="app"
          headBranch="dark-mode"
          baseRepository={null}
          baseBranch="main"
          additions={120}
          deletions={14}
          changedFiles={6}
          announcement=""
          refresh={
            <RefreshPullRequestView
              loading={false}
              request="pull request"
              forge="GitHub"
              onRefresh={onRefresh}
            />
          }
          merge={
            <MergeStatusView mergeable="mergeable" forge="GitHub" base="main" head="dark-mode" />
          }
          checksSummary={
            <ChecksSummaryView
              loaded
              request="pull request"
              state="failure"
              summary="1 failed · 1 passed"
            />
          }
          checks={
            <ChecksListView reference="#42">
              <CheckRowView name="Lint" state="success" url={null} />
              <CheckRowView name="Tests" state="failure" url={null} />
            </ChecksListView>
          }
        />
      </PullRequestEntryView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("article", { name: "Pull request #42" })).toBeVisible();
    await expect(canvas.getByRole("region", { name: "Merge" })).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Refresh pull request" }));
    await expect(onRefresh).toHaveBeenCalledOnce();
  },
};

export const Merged: Story = {
  args: {
    subject: "Merge request",
    forge: "GitLab",
    children: (
      <PullRequestEntryView>
        <PullRequestDetailsView
          subject="Merge request"
          reference="!7"
          forge="GitLab"
          badge={<ForgeBadge provider="gitlab" />}
          state="merged"
          title="Fix the sidebar"
          url="https://gitlab.com/chef/app/-/merge_requests/7"
          body=""
          headBranch="sidebar"
          baseRepository="chef/app"
          baseBranch="main"
          additions={3}
          deletions={1}
          changedFiles={1}
          announcement="Merge request !7 merged."
          checksSummary={
            <ChecksSummaryView
              loaded
              request="merge request"
              state={undefined}
              summary="No checks reported"
            />
          }
        />
      </PullRequestEntryView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("region", { name: "Merge" })).toBeNull();
    await expect(canvas.getByText("No description provided.")).toBeVisible();
    await expect(canvas.getByText("1 file changed")).toBeVisible();
  },
};

export const Conflicts: Story = {
  render: () => (
    <MergeStatusView
      mergeable="conflicting"
      forge="GitHub"
      base="main"
      head="dark-mode"
      action={
        <QuickPromptButtonView
          label="Fix conflicts"
          variant="outline"
          disabled={false}
          describedBy={undefined}
          onClick={onFix}
        />
      }
    />
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Fix conflicts" }));
    await expect(onFix).toHaveBeenCalledOnce();
  },
};

export const ConflictsWithoutAgent: Story = {
  render: () => (
    <MergeStatusView mergeable="conflicting" forge="GitHub" base="main" head="dark-mode" />
  ),
};

export const CheckingConflicts: Story = {
  render: () => <MergeStatusView mergeable="unknown" forge="GitHub" base="main" head="dark-mode" />,
};

export const NoPullRequest: Story = {
  args: {
    children: (
      <PullRequestEntryView>
        <MissingPullRequestView
          name="app"
          branch="dark-mode"
          request="pull request"
          creatable
          onCreate={onCreate}
        >
          <WorkspaceStatusMessageView failed={false}>
            No pull request on GitHub yet.
          </WorkspaceStatusMessageView>
        </MissingPullRequestView>
      </PullRequestEntryView>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Create pull request" }));
    await expect(onCreate).toHaveBeenCalledOnce();
  },
};

export const Loading: Story = {
  args: { loading: true, children: <PullRequestsLoadingView forge="GitHub" /> },
};

export const Failed: Story = {
  args: {
    children: (
      <PullRequestsErrorView
        requests="pull requests"
        message="Sign in to GitHub with gh."
        loading={false}
        onRetry={onRetry}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(onRetry).toHaveBeenCalledOnce();
  },
};

export const NoWorkspace: Story = {
  render: () => <NoRepositoryWorkspaceView requests="Pull requests" />,
};
