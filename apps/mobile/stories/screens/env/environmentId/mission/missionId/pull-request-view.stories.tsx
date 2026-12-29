import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  MissionPullRequestView,
  PullRequestFormView,
  PullRequestStatusView,
} from "../../../../../../src/screens/env/environmentId/mission/missionId/pull-request-view";

const title = fn();

const meta = {
  title: "Screens/Mission/Pull request",
  component: MissionPullRequestView,
  args: {
    noun: "pull request",
    onCreate: fn(),
    children: (
      <PullRequestFormView
        from="fix-scaling-test"
        into="main"
        title="Fix the scaling test"
        body=""
        onTitle={title}
        onBody={fn()}
      />
    ),
  },
} satisfies Meta<typeof MissionPullRequestView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Title"), "!");
    await expect(title).toHaveBeenCalledWith("Fix the scaling test!");
    await userEvent.click(canvas.getByRole("button", { name: "Create pull request" }));
    await expect(args.onCreate).toHaveBeenCalled();
  },
};

export const NoTitle: Story = {
  args: {
    noun: "merge request",
    disabled: true,
    children: (
      <PullRequestFormView from="Detached HEAD" title="" body="" onTitle={fn()} onBody={fn()} />
    ),
  },
};

export const Creating: Story = { args: { busy: true } };

export const Loading: Story = {
  args: { disabled: true, children: <PullRequestStatusView onRetry={fn()} /> },
};

export const Failed: Story = {
  args: {
    disabled: true,
    children: <PullRequestStatusView error="Sign in to GitHub on Studio." onRetry={fn()} />,
  },
};
