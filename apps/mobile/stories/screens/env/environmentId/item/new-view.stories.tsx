import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { ChoiceRowsView, ChoiceRowView } from "../../../../../src/contributions/details-view";
import {
  ComparisonView,
  NewPullRequestView,
  NoPullRequestView,
  RepositoryProblemView,
} from "../../../../../src/screens/env/environmentId/item/new-view";
import { Note } from "../../../../../src/ui/list";

const retry = fn();

const meta = {
  title: "Screens/Contribution/New pull request",
  component: NewPullRequestView,
  args: {
    noun: "pull request",
    server: "Studio",
    repository: "suiramdev/chef",
    from: "fix-scaling-test",
    into: "main",
    comparison: (
      <ComparisonView
        commits="2 commits"
        files="3 files"
        additions={24}
        deletions={6}
        unpublished
      />
    ),
    title: "Fix the scaling test",
    body: "Limits the worker pool.",
    bodyLimit: 65536,
    draft: false,
    onRepository: fn(),
    onFrom: fn(),
    onInto: fn(),
    onTitle: fn(),
    onBody: fn(),
    onDraft: fn(),
    onWrite: fn(),
    onCreate: fn(),
    children: (
      <ChoiceRowsView>
        <ChoiceRowView title="Reviewers" value="Ada" onOpen={fn()} />
        <ChoiceRowView title="Labels" onOpen={fn()} />
      </ChoiceRowsView>
    ),
  },
} satisfies Meta<typeof NewPullRequestView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /From/ }));
    await expect(args.onFrom).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("switch", { name: "Draft" }));
    await expect(args.onDraft).toHaveBeenCalledWith(true);
    await userEvent.click(canvas.getByRole("button", { name: "Write with AI" }));
    await expect(args.onWrite).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Create pull request" }));
    await expect(args.onCreate).toHaveBeenCalled();
  },
};

export const Draft: Story = { args: { draft: true } };

export const Writing: Story = { args: { writing: true, disabled: true, writeDisabled: true } };

export const SameBranch: Story = {
  args: {
    from: "main",
    disabled: true,
    writeDisabled: true,
    comparison: <Note>Choose two different branches.</Note>,
  },
};

export const DescriptionTooLong: Story = {
  args: { bodyLimit: 10, disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Shorten it to 10 characters.")).toBeVisible();
  },
};

export const RepositoryProblem: Story = {
  args: {
    from: "Choose a branch",
    into: "Choose a branch",
    disabled: true,
    writeDisabled: true,
    comparison: <RepositoryProblemView error="Sign in to GitHub on Studio." onRetry={retry} />,
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(retry).toHaveBeenCalled();
  },
};

export const NoRepository: Story = {
  render: () => <NoPullRequestView reason="no-repository" />,
};

export const NotConnected: Story = {
  render: () => <NoPullRequestView reason="not-connected" />,
};
