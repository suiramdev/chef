import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  BranchCardView,
  CommitBoxView,
  DiscardDialogView,
  FoundPullRequestView,
  LastCommitView,
  NoPullRequestView,
} from "../../../../src/renderer/pages/mission/ui/git-panel-parts-view";
import { ChecksSummaryView } from "../../../../src/renderer/pages/mission/ui/pull-request-parts-view";

const onShow = fn();
const onCreate = fn();
const onMessageChange = fn();
const onCommit = fn();
const onGenerate = fn();
const onStop = fn();
const onCancel = fn();
const onConfirm = fn();

const meta = {
  title: "Mission/Git panel parts",
  component: BranchCardView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    name: "dark-mode",
    upstream: "origin/dark-mode",
    publishable: true,
    ahead: 0,
    behind: 0,
    disabled: false,
    onAction: fn(),
    lastCommit: (
      <LastCommitView hash="4f2c91ab03de" subject="Add dark mode" message="Add dark mode" pushed />
    ),
  },
} satisfies Meta<typeof BranchCardView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const UpToDate: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText("· Up to date")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "More Git actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Fetch" }));
    await expect(args.onAction).toHaveBeenCalledWith("fetch");
  },
};

export const ToPush: Story = {
  args: {
    ahead: 2,
    lastCommit: (
      <LastCommitView
        hash="4f2c91ab03de"
        subject="Add dark mode"
        message="Add dark mode"
        pushed={false}
      />
    ),
  },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Push 2" }));
    await expect(args.onAction).toHaveBeenCalledWith("push");
  },
};

export const ToPull: Story = {
  args: { ahead: 1, behind: 3 },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Pull 3" }));
    await expect(args.onAction).toHaveBeenCalledWith("pull");
  },
};

export const Pushing: Story = {
  args: { ahead: 2, pending: "push", disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Push 2" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
  },
};

export const Fetching: Story = { args: { pending: "fetch", disabled: true } };

export const NotPublished: Story = {
  args: { upstream: null, lastCommit: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Publish branch" })).toBeEnabled();
  },
};

export const DetachedHead: Story = {
  args: { name: null, upstream: null, publishable: false, lastCommit: undefined },
};

export const WithPullRequest: Story = {
  args: {
    pullRequest: (
      <FoundPullRequestView
        request="pull request"
        reference="#42"
        title="Add dark mode"
        state="open"
        checks={
          <ChecksSummaryView loaded request="pull request" state="success" summary="3 passed" />
        }
        onShow={onShow}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "View pull request #42" }));
    await expect(onShow).toHaveBeenCalledOnce();
  },
};

export const WithoutPullRequest: Story = {
  args: { pullRequest: <NoPullRequestView request="pull request" onShow={onCreate} /> },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Create pull request" }));
    await expect(onCreate).toHaveBeenCalledOnce();
  },
};

export const Commit: Story = {
  render: () => (
    <CommitBoxView
      message="Add dark mode"
      staged={2}
      unstaged={1}
      canPush
      canAmend
      disabled={false}
      onMessageChange={onMessageChange}
      onCommit={onCommit}
      onGenerate={onGenerate}
      onStop={onStop}
    />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("2 staged changes.")).toBeVisible();
    await userEvent.type(
      canvas.getByRole("textbox", { name: "Commit message" }),
      "{Meta>}{Enter}{/Meta}",
    );

    await expect(onCommit).toHaveBeenLastCalledWith({ amend: false, push: false });
    await userEvent.click(canvas.getByRole("button", { name: "Generate commit message" }));
    await expect(onGenerate).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "More commit actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Commit and push" }));
    await expect(onCommit).toHaveBeenLastCalledWith({ amend: false, push: true });
  },
};

export const CommitAll: Story = {
  render: () => (
    <CommitBoxView
      message=""
      staged={0}
      unstaged={3}
      canPush={false}
      canAmend={false}
      disabled={false}
      onMessageChange={onMessageChange}
      onCommit={onCommit}
      onGenerate={onGenerate}
      onStop={onStop}
    />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Nothing staged — commits all 3 changes.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Commit all" })).toBeDisabled();
  },
};

export const CommitLongSubject: Story = {
  render: () => (
    <CommitBoxView
      message="Add a dark mode that follows the system setting and remembers what you chose last"
      staged={1}
      unstaged={0}
      canPush
      canAmend={false}
      disabled={false}
      onMessageChange={onMessageChange}
      onCommit={onCommit}
      onGenerate={onGenerate}
      onStop={onStop}
    />
  ),
};

export const CommitWriting: Story = {
  render: () => (
    <CommitBoxView
      message=""
      staged={1}
      unstaged={0}
      canPush
      canAmend={false}
      writing
      disabled={false}
      onMessageChange={onMessageChange}
      onCommit={onCommit}
      onGenerate={onGenerate}
      onStop={onStop}
    />
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Stop" }));
    await expect(onStop).toHaveBeenCalledOnce();
  },
};

export const CommitWriteFailed: Story = {
  render: () => (
    <CommitBoxView
      message="Add dark mode"
      staged={1}
      unstaged={0}
      canPush
      canAmend={false}
      writeError="The model didn't answer."
      disabled={false}
      onMessageChange={onMessageChange}
      onCommit={onCommit}
      onGenerate={onGenerate}
      onStop={onStop}
    />
  ),
};

export const Committing: Story = {
  render: () => (
    <CommitBoxView
      message="Add dark mode"
      staged={1}
      unstaged={0}
      canPush
      canAmend={false}
      committing
      disabled
      onMessageChange={onMessageChange}
      onCommit={onCommit}
      onGenerate={onGenerate}
      onStop={onStop}
    />
  ),
  play: async ({ canvas }) => {
    const commit = canvas.getByRole("button", { name: "Commit" });

    await expect(commit).toBeDisabled();
    await expect(commit).toHaveAttribute("aria-busy", "true");
  },
};

export const DiscardOneFile: Story = {
  render: () => (
    <DiscardDialogView
      open
      count={1}
      newFiles={0}
      fileName="App.tsx"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  ),
  play: async () => {
    await waitFor(() =>
      expect(
        screen.getByRole("alertdialog", { name: "Discard changes to App.tsx?" }),
      ).toBeVisible(),
    );

    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    await expect(onConfirm).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(onCancel).toHaveBeenCalledOnce();
  },
};

export const DiscardNewFile: Story = {
  render: () => (
    <DiscardDialogView
      open
      count={1}
      newFiles={1}
      fileName="notes.md"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  ),
  play: async () => {
    await waitFor(() =>
      expect(screen.getByText("This new file is deleted. This can't be undone.")).toBeVisible(),
    );
  },
};

export const DiscardSeveralFiles: Story = {
  render: () => (
    <DiscardDialogView open count={5} newFiles={2} onCancel={onCancel} onConfirm={onConfirm} />
  ),
  play: async () => {
    await waitFor(() =>
      expect(screen.getByText("2 new files are deleted. This can't be undone.")).toBeVisible(),
    );
  },
};
