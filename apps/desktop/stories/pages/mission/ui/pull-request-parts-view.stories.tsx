import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  CheckRowView,
  ChecksListView,
  ChecksSummaryView,
  CreatePullRequestView,
  PullRequestStateIcon,
  QuickPromptButtonView,
  QuickPromptReasonView,
  stateLabels,
  WorkspaceStatusMessageView,
} from "../../../../src/renderer/pages/mission/ui/pull-request-parts-view";

const onSubmit = fn();
const onCancel = fn();
const onPrompt = fn();

const meta = {
  title: "Mission/Pull request parts",
  component: ChecksSummaryView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    loaded: true,
    request: "pull request",
    state: "success",
    summary: "3 passed",
  },
} satisfies Meta<typeof ChecksSummaryView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ChecksPassed: Story = {};

export const ChecksFailed: Story = { args: { state: "failure", summary: "1 failed · 2 passed" } };

export const ChecksPending: Story = { args: { state: "pending", summary: "2 pending" } };

export const ChecksSkipped: Story = { args: { state: "skipped", summary: "1 skipped" } };

export const NoChecks: Story = { args: { state: undefined, summary: "No checks reported" } };

export const ChecksNotLoaded: Story = {
  args: { loaded: false },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Checks load when you refresh the pull request.")).toBeVisible();
  },
};

export const States: Story = {
  render: () => (
    <ul className="flex flex-col gap-2 text-body [&_svg]:size-4">
      <li className="flex items-center gap-2">
        <PullRequestStateIcon state="open" /> {stateLabels.open}
      </li>
      <li className="flex items-center gap-2">
        <PullRequestStateIcon state="draft" /> {stateLabels.draft}
      </li>
      <li className="flex items-center gap-2">
        <PullRequestStateIcon state="merged" /> {stateLabels.merged}
      </li>
      <li className="flex items-center gap-2">
        <PullRequestStateIcon state="closed" /> {stateLabels.closed}
      </li>
    </ul>
  ),
};

export const ChecksList: Story = {
  render: () => (
    <ChecksListView reference="#42">
      <CheckRowView name="Lint" state="success" url="https://github.com/checks/lint" />
      <CheckRowView name="Tests" state="failure" url="https://github.com/checks/tests" />
      <CheckRowView name="Build" state="pending" url={null} />
      <CheckRowView name="Deploy" state="skipped" url={null} />
    </ChecksListView>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "Checks for #42" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Lint" })).toBeVisible();
    await expect(canvas.queryByRole("link", { name: "Build" })).toBeNull();
  },
};

export const WorkspaceStatus: Story = {
  render: () => (
    <WorkspaceStatusMessageView failed={false}>
      No pull request on GitHub yet.
    </WorkspaceStatusMessageView>
  ),
};

export const WorkspaceUnavailable: Story = {
  render: () => (
    <WorkspaceStatusMessageView failed>Sign in to GitHub with gh.</WorkspaceStatusMessageView>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toBeVisible();
  },
};

export const Create: Story = {
  render: () => (
    <CreatePullRequestView
      request="pull request"
      cli="gh"
      head="chef/app:dark-mode"
      base="chef/app:main"
      defaultTitle="Add dark mode"
      onSubmit={onSubmit}
      onCancel={onCancel}
    />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Title" })).toHaveValue("Add dark mode");
    await userEvent.click(canvas.getByRole("button", { name: "Create pull request" }));
    await expect(onSubmit).toHaveBeenCalledWith({ title: "Add dark mode", body: "" });
  },
};

export const QuickPrompt: Story = {
  render: () => (
    <QuickPromptButtonView
      label="Fix conflicts"
      variant="outline"
      disabled={false}
      describedBy={undefined}
      onClick={onPrompt}
    />
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Fix conflicts" }));
    await expect(onPrompt).toHaveBeenCalledOnce();
  },
};

export const QuickPromptUnavailable: Story = {
  render: () => (
    <div className="flex items-center gap-3 text-caption text-muted-foreground">
      <QuickPromptButtonView
        label="Fix conflicts"
        disabled
        describedBy="quick-prompt-reason"
        onClick={onPrompt}
      />
      <QuickPromptReasonView id="quick-prompt-reason" failed={false}>
        Reconnect to message the agent.
      </QuickPromptReasonView>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Fix conflicts" })).toHaveAccessibleDescription(
      "Reconnect to message the agent.",
    );
  },
};

export const QuickPromptFailed: Story = {
  render: () => (
    <div className="flex items-center gap-3 text-caption text-muted-foreground">
      <QuickPromptButtonView
        label="Fix conflicts"
        disabled={false}
        describedBy="quick-prompt-error"
        onClick={onPrompt}
      />
      <QuickPromptReasonView id="quick-prompt-error" failed>
        The agent didn't get this message.
      </QuickPromptReasonView>
    </div>
  ),
};
