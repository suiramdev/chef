import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  FoldedWorkspaceView,
  MissionWorkspacesView,
  SingleWorkspaceView,
  WorkspacePathView,
} from "../../../../src/renderer/pages/mission/ui/MissionWorkspacesView";

const showFolder = fn();

const meta = {
  title: "Mission/Workspaces",
  component: MissionWorkspacesView,
  subcomponents: { SingleWorkspaceView, FoldedWorkspaceView, WorkspacePathView },
  decorators: [
    (Story) => (
      <div className="w-80 text-body">
        <Story />
      </div>
    ),
  ],
  args: {
    several: false,
    checkout: false,
    refreshing: false,
    disabled: false,
    onRefresh: fn(),
    children: (
      <SingleWorkspaceView
        name="chef"
        url="https://github.com/suiramdev/chef"
        branch="fix/sidebar-scroll"
        target="main"
        path={
          <WorkspacePathView
            path="/Users/dev/worktrees/chef"
            folder="Show in Finder"
            onShow={showFolder}
            onCopy={fn()}
          />
        }
      />
    ),
  },
} satisfies Meta<typeof MissionWorkspacesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const One: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Refresh" }));
    await expect(args.onRefresh).toHaveBeenCalledOnce();
    await expect(canvas.getByRole("link", { name: "chef" })).toHaveAttribute(
      "href",
      "https://github.com/suiramdev/chef",
    );

    await userEvent.click(
      canvas.getByRole("button", { name: "Show in Finder: /Users/dev/worktrees/chef" }),
    );

    await expect(showFolder).toHaveBeenCalledOnce();
  },
};

export const Several: Story = {
  args: {
    several: true,
    children: (
      <>
        <FoldedWorkspaceView
          name="chef"
          branch="fix/sidebar-scroll"
          target="main"
          path={<WorkspacePathView path="/srv/worktrees/chef" onShow={fn()} onCopy={fn()} />}
        />
        <FoldedWorkspaceView
          name="chef-catalog"
          branch={null}
          target={null}
          path={
            <WorkspacePathView path="/srv/worktrees/chef-catalog" onShow={fn()} onCopy={fn()} />
          }
        />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^chef\s*fix/ }));
    await expect(
      await canvas.findByRole("button", { name: "Copy path: /srv/worktrees/chef" }),
    ).toBeInTheDocument();
  },
};

export const ExistingCheckout: Story = { args: { checkout: true } };

export const Refreshing: Story = { args: { refreshing: true, disabled: true } };

export const RefreshFailed: Story = {
  args: { error: "The checkout has moved.", source: "request" },
};

export const ServiceFailed: Story = {
  args: { error: "The local service didn't answer.", source: "service" },
};
