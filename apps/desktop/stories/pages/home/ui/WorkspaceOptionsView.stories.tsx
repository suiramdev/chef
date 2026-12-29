import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  BranchPickerView,
  WorkspaceOptionsView,
} from "../../../../src/renderer/pages/home/ui/WorkspaceOptionsView";

const chooseBranch = fn();

const meta = {
  title: "Home/Workspace options",
  component: WorkspaceOptionsView,
  args: { mode: "worktree", disabled: false, onModeChange: fn() },
} satisfies Meta<typeof WorkspaceOptionsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NewWorktree: Story = {
  args: {
    children: (
      <BranchPickerView
        repository="chef"
        existing={false}
        label="main"
        named={false}
        branches={["main", "next", "sidebar-order"]}
        checkedOut={[]}
        value="main"
        disabled={false}
        error={undefined}
        onValueChange={chooseBranch}
      />
    ),
  },
  play: async ({ canvas, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Workspace: New worktree" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Existing branch" }));
    await expect(args.onModeChange).toHaveBeenCalledWith("branch");
  },
};

export const ExistingBranch: Story = {
  args: {
    mode: "branch",
    children: (
      <BranchPickerView
        repository="chef"
        existing
        label="choose a branch"
        named={false}
        branches={["main", "next", "sidebar-order"]}
        checkedOut={["next"]}
        value={null}
        disabled={false}
        error={undefined}
        onValueChange={chooseBranch}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByLabelText("Branch for chef: choose a branch"));

    await expect(await screen.findByRole("option", { name: /^next/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await userEvent.click(screen.getByRole("option", { name: "sidebar-order" }));
    await expect(chooseBranch).toHaveBeenCalledWith("sidebar-order");
  },
};

export const SeveralRepositories: Story = {
  args: {
    children: (
      <>
        <BranchPickerView
          repository="chef"
          existing={false}
          label="main"
          named
          branches={["main"]}
          checkedOut={[]}
          value="main"
          disabled={false}
          error={undefined}
          onValueChange={chooseBranch}
        />
        <BranchPickerView
          repository="chef-catalog"
          existing={false}
          label="loading branches…"
          named
          branches={undefined}
          checkedOut={[]}
          value={null}
          disabled={false}
          error={undefined}
          onValueChange={chooseBranch}
        />
        <BranchPickerView
          repository="website"
          existing={false}
          label="branches unavailable"
          named
          branches={undefined}
          checkedOut={[]}
          value={null}
          disabled={false}
          error="Git couldn’t read this folder."
          onValueChange={chooseBranch}
        />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByLabelText("Base branch for website: branches unavailable"),
    ).toBeDisabled();
  },
};

export const ExistingCheckout: Story = { args: { mode: "checkout" } };

export const Disabled: Story = { args: { disabled: true } };
