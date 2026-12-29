import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  MissionPullRequestsView,
  PullRequestRowView,
  WorkspaceRowView,
} from "../../../../src/renderer/pages/mission/ui/MissionPullRequestsView";
import {
  ChecksSummaryView,
  CreatePullRequestView,
  QuickPromptButtonView,
  QuickPromptReasonView,
  WorkspaceStatusMessageView,
} from "../../../../src/renderer/pages/mission/ui/pull-request-parts-view";

const onDetails = fn();
const onFix = fn();
const onCreate = fn();
const onCancel = fn();

const meta = {
  title: "Mission/Pull requests",
  component: MissionPullRequestsView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    heading: "Pull request",
    request: "pull request",
    forge: "GitHub",
    loading: false,
    announcement: "",
    listLabel: "Pull requests by repository",
    onRefresh: fn(),
    children: (
      <PullRequestRowView
        reference="#42"
        title="Add dark mode"
        url="https://github.com/chef/app/pull/42"
        state="open"
        headBranch="dark-mode"
        baseBranch="main"
        checks={
          <ChecksSummaryView loaded request="pull request" state="success" summary="3 passed" />
        }
        onDetails={onDetails}
      />
    ),
  },
} satisfies Meta<typeof MissionPullRequestsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("list", { name: "Pull requests by repository" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Details for #42" }));
    await expect(onDetails).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Refresh pull request" }));
    await expect(args.onRefresh).toHaveBeenCalledOnce();
  },
};

export const Conflicting: Story = {
  args: {
    children: (
      <PullRequestRowView
        reference="#42"
        title="Add dark mode"
        url="https://github.com/chef/app/pull/42"
        state="open"
        headBranch="dark-mode"
        baseBranch="main"
        conflicting
        fix={
          <QuickPromptButtonView
            label="Fix conflicts"
            variant="outline"
            disabled
            describedBy="fix-reason"
            onClick={onFix}
          />
        }
        fixReason={
          <QuickPromptReasonView id="fix-reason" failed={false}>
            Sending to the agent…
          </QuickPromptReasonView>
        }
        onDetails={onDetails}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Conflicts with main")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Fix conflicts" })).toBeDisabled();
  },
};

export const SeveralRepositories: Story = {
  args: {
    heading: "Pull requests",
    children: (
      <>
        <PullRequestRowView
          reference="#42"
          title="Add dark mode"
          url="https://github.com/chef/app/pull/42"
          state="merged"
          repository="app"
          headBranch="dark-mode"
          baseBranch="main"
          onDetails={onDetails}
        />
        <PullRequestRowView
          reference="#8"
          title="Describe the themes"
          url="https://github.com/chef/docs/pull/8"
          state="closed"
          repository="docs"
          headBranch="themes"
          baseBranch="main"
          onDetails={onDetails}
        />
        <WorkspaceRowView
          name="website"
          branch="dark-mode"
          status="none"
          request="pull request"
          creatable
          onCreate={onCreate}
        >
          <WorkspaceStatusMessageView failed={false}>
            No pull request on GitHub yet.
          </WorkspaceStatusMessageView>
        </WorkspaceRowView>
        <WorkspaceRowView
          name="mobile"
          branch={null}
          status="detached"
          request="pull request"
          onCreate={onCreate}
        >
          <WorkspaceStatusMessageView failed={false}>
            This checkout has no branch (detached HEAD), so no pull request can match it.
          </WorkspaceStatusMessageView>
        </WorkspaceRowView>
        <WorkspaceRowView
          name="tools"
          branch="main"
          status="unavailable"
          request="pull request"
          onCreate={onCreate}
        >
          <WorkspaceStatusMessageView failed>Sign in to GitHub with gh.</WorkspaceStatusMessageView>
        </WorkspaceRowView>
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("listitem")).toHaveLength(5);
    await userEvent.click(canvas.getByRole("button", { name: "Create pull request" }));
    await expect(onCreate).toHaveBeenCalledOnce();
  },
};

export const Creating: Story = {
  args: {
    children: (
      <WorkspaceRowView
        name="app"
        branch="dark-mode"
        status="none"
        request="pull request"
        onCreate={onCreate}
        form={
          <CreatePullRequestView
            request="pull request"
            cli="gh"
            head="chef/app:dark-mode"
            base="chef/app:main"
            defaultTitle="Add dark mode"
            onSubmit={async () => {}}
            onCancel={onCancel}
          />
        }
      >
        <WorkspaceStatusMessageView failed={false}>
          No pull request on GitHub yet.
        </WorkspaceStatusMessageView>
      </WorkspaceRowView>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Cancel" }));
    await expect(onCancel).toHaveBeenCalledOnce();
  },
};

export const Loading: Story = {
  args: { loading: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Refresh pull request" })).toBeDisabled();
  },
};

export const Failed: Story = {
  args: { error: "GitHub didn't answer.", children: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "GitHub didn't answer. Refresh to try again.",
    );

    await expect(canvas.queryByRole("list")).toBeNull();
  },
};
