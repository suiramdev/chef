import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { MergePullRequestDialogView } from "../../../../src/renderer/pages/mission/ui/pull-request-actions-view";
import {
  CreatePullRequestView,
  QuickPromptButtonView,
  QuickPromptReasonView,
} from "../../../../src/renderer/pages/mission/ui/pull-request-parts-view";
import {
  CreateManuallyTriggerView,
  CreatePullRequestDialogView,
  FixConflictsToastView,
  MarkReadyToastView,
  OpenPullRequestToastView,
  OpenTriggerView,
  SquashToastView,
  SquashTriggerView,
} from "../../../../src/renderer/pages/mission/ui/WorkDoneToastView";

const onOpenChange = fn();
const onPrompt = fn();
const onCancel = fn();
const onFix = fn();
const onDismiss = fn();
const onMarkReady = fn();
const onSquash = fn();
const onMethodChange = fn();
const onMerge = fn();

const meta = {
  title: "Mission/Work done toast",
  component: OpenPullRequestToastView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    title: "Work finished",
    request: "pull request",
    onDismiss: fn(),
    children: (
      <CreatePullRequestDialogView
        open={false}
        onOpenChange={onOpenChange}
        request="pull request"
        trigger={<OpenTriggerView request="pull request" />}
      >
        {null}
      </CreatePullRequestDialogView>
    ),
  },
} satisfies Meta<typeof OpenPullRequestToastView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OpenManually: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open a pull request" }));
    await expect(onOpenChange).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Close toast" }));
    await expect(args.onDismiss).toHaveBeenCalledOnce();
  },
};

export const OpenWithAgent: Story = {
  args: {
    quickAction: (
      <QuickPromptButtonView
        label="Open a pull request"
        disabled={false}
        describedBy={undefined}
        onClick={onPrompt}
      />
    ),
    children: (
      <CreatePullRequestDialogView
        open={false}
        onOpenChange={onOpenChange}
        request="pull request"
        trigger={<CreateManuallyTriggerView request="pull request" />}
      >
        {null}
      </CreatePullRequestDialogView>
    ),
  },
  play: async ({ canvas }) => {
    await waitFor(() =>
      expect(canvas.getByRole("group", { name: "Open a pull request" })).toBeVisible(),
    );

    await userEvent.click(canvas.getByRole("button", { name: "Open a pull request" }));
    await expect(onPrompt).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(
        canvas.getByRole("button", { name: "Create the pull request manually" }),
      ).toBeVisible(),
    );
  },
};

export const AgentUnavailable: Story = {
  args: {
    title: "Work finished in app",
    quickAction: (
      <QuickPromptButtonView
        label="Open a pull request"
        disabled
        describedBy="open-reason"
        onClick={onPrompt}
      />
    ),
    reason: (
      <QuickPromptReasonView id="open-reason" failed={false}>
        Reconnect to message the agent.
      </QuickPromptReasonView>
    ),
  },
};

export const CreateDialog: Story = {
  args: {
    children: (
      <CreatePullRequestDialogView
        open
        onOpenChange={onOpenChange}
        request="pull request"
        trigger={<OpenTriggerView request="pull request" />}
      >
        <CreatePullRequestView
          request="pull request"
          cli="gh"
          head="chef/app:dark-mode"
          base="chef/app:main"
          defaultTitle="Add dark mode"
          onSubmit={async () => {}}
          onCancel={onCancel}
        />
      </CreatePullRequestDialogView>
    ),
  },
  play: async () => {
    await waitFor(() =>
      expect(screen.getByRole("dialog", { name: "Open a pull request" })).toBeVisible(),
    );

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(onCancel).toHaveBeenCalledOnce();
  },
};

export const FixConflicts: Story = {
  render: () => (
    <FixConflictsToastView
      title="Work finished"
      reference="Pull request #42"
      state="open"
      baseBranch="main"
      action={
        <QuickPromptButtonView
          label="Fix conflicts"
          variant="primary"
          disabled={false}
          describedBy="fix-error"
          onClick={onFix}
        />
      }
      reason={
        <QuickPromptReasonView id="fix-error" failed>
          The agent didn't get this message.
        </QuickPromptReasonView>
      }
      onDismiss={onDismiss}
    />
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Fix conflicts" }));
    await expect(onFix).toHaveBeenCalledOnce();
  },
};

export const MarkReady: Story = {
  render: () => (
    <MarkReadyToastView
      title="Work finished"
      reference="Pull request #42"
      state="draft"
      onMarkReady={onMarkReady}
      onDismiss={onDismiss}
    />
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Mark as ready" }));
    await expect(onMarkReady).toHaveBeenCalledOnce();
  },
};

export const MarkingReady: Story = {
  render: () => (
    <MarkReadyToastView
      title="Work finished"
      reference="Pull request #42"
      state="draft"
      busy
      onMarkReady={onMarkReady}
      onDismiss={onDismiss}
    />
  ),
};

export const MarkReadyFailed: Story = {
  render: () => (
    <MarkReadyToastView
      title="Work finished"
      reference="Pull request #42"
      state="draft"
      error="GitHub didn't answer."
      onMarkReady={onMarkReady}
      onDismiss={onDismiss}
    />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("GitHub didn't answer.");
  },
};

export const Squash: Story = {
  render: () => (
    <SquashToastView
      title="Work finished"
      reference="Pull request #42"
      state="open"
      onDismiss={onDismiss}
      action={
        <MergePullRequestDialogView
          open={false}
          onOpenChange={onSquash}
          trigger={<SquashTriggerView />}
          reference="#42"
          baseBranch="main"
          methods={["squash", "merge"]}
          method="squash"
          onMethodChange={onMethodChange}
          onMerge={onMerge}
        />
      }
    />
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Squash & merge" }));
    await expect(onSquash).toHaveBeenCalled();
  },
};
