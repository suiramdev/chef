import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  EditPullRequestDialogView,
  EditPullRequestFormView,
  MergePullRequestDialogView,
  MergePullRequestView,
  MergeTriggerView,
} from "../../../../src/renderer/pages/mission/ui/pull-request-actions-view";

const onSave = fn();
const onCancel = fn();
const onEditOpenChange = fn();

const meta = {
  title: "Mission/Pull request actions",
  component: MergePullRequestDialogView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  argTypes: { open: { control: false }, method: { control: false } },
  args: {
    open: true,
    onOpenChange: fn(),
    reference: "#42",
    baseBranch: "main",
    methods: ["squash", "merge", "rebase"],
    method: "squash",
    onMethodChange: fn(),
    onMerge: fn(),
  },
} satisfies Meta<typeof MergePullRequestDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Merge: Story = {
  play: async ({ args }) => {
    await waitFor(() =>
      expect(screen.getByRole("alertdialog", { name: "Merge #42 into main?" })).toBeVisible(),
    );

    await userEvent.click(screen.getByRole("radio", { name: "Rebase and merge" }));
    await expect(args.onMethodChange).toHaveBeenCalledWith("rebase");
    await userEvent.click(screen.getByRole("button", { name: "Squash and merge" }));
    await expect(args.onMerge).toHaveBeenCalledOnce();
  },
};

export const MergeWithWarning: Story = {
  args: { warning: "Some checks aren't passing.", methods: ["merge"], method: "merge" },
};

export const Merging: Story = {
  args: { merging: true },
  play: async () => {
    const merge = await screen.findByRole("button", { name: "Squash and merge" });

    await expect(merge).toBeDisabled();
    await expect(merge).toHaveAttribute("aria-busy", "true");
    await expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  },
};

export const MergeFailed: Story = {
  args: { error: "GitHub refused the merge." },
  play: async () => {
    await expect(await screen.findByRole("alert")).toHaveTextContent("GitHub refused the merge.");
  },
};

export const ReadyToMerge: Story = {
  args: {
    open: false,
    trigger: (
      <MergeTriggerView label="Merge pull request" blocked={false} describedBy="merge-reason" />
    ),
  },
  render: (args) => (
    <MergePullRequestView reasonId="merge-reason" reason="Ready to merge into main.">
      <MergePullRequestDialogView {...args} />
    </MergePullRequestView>
  ),
  play: async ({ args, canvas }) => {
    const trigger = canvas.getByRole("button", { name: "Merge pull request" });

    await expect(trigger).toHaveAccessibleDescription("Ready to merge into main.");
    await userEvent.click(trigger);
    await expect(args.onOpenChange).toHaveBeenCalled();
  },
};

export const Blocked: Story = {
  args: {
    open: false,
    trigger: <MergeTriggerView label="Merge pull request" blocked describedBy="blocked-reason" />,
  },
  render: (args) => (
    <MergePullRequestView
      reasonId="blocked-reason"
      reason="Resolve the conflicts with main before merging."
    >
      <MergePullRequestDialogView {...args} />
    </MergePullRequestView>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Merge pull request" })).toBeDisabled();
  },
};

export const Edit: Story = {
  render: () => (
    <EditPullRequestDialogView
      open
      onOpenChange={onEditOpenChange}
      title="Edit pull request #42"
      description="Changes are saved to GitHub with your gh sign-in."
    >
      <EditPullRequestFormView
        request="pull request"
        forge="GitHub"
        initialTitle="Add dark mode"
        initialBody="Follows the system setting."
        initialBase="main"
        headBranch="dark-mode"
        baseRepository={null}
        branches={["main", "next"]}
        onSubmit={onSave}
        onCancel={onCancel}
      />
    </EditPullRequestDialogView>
  ),
  play: async () => {
    await waitFor(() =>
      expect(screen.getByRole("dialog", { name: "Edit pull request #42" })).toBeVisible(),
    );

    await waitFor(() => expect(screen.getByText("Merges dark-mode into main.")).toBeVisible());
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await expect(onSave).toHaveBeenCalledWith({
      title: "Add dark mode",
      body: "Follows the system setting.",
      base: "main",
    });
  },
};

export const EditClosed: Story = {
  render: () => (
    <EditPullRequestDialogView
      open={false}
      onOpenChange={onEditOpenChange}
      title="Edit pull request #42"
      description="Changes are saved to GitHub with your gh sign-in."
    >
      {null}
    </EditPullRequestDialogView>
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    await expect(onEditOpenChange).toHaveBeenCalled();
  },
};

export const EditLoadingBranches: Story = {
  render: () => (
    <EditPullRequestFormView
      request="pull request"
      forge="GitHub"
      initialTitle="Add dark mode"
      initialBody=""
      initialBase="main"
      headBranch="dark-mode"
      baseRepository={null}
      branches={["main"]}
      loadingBranches
      onSubmit={onSave}
      onCancel={onCancel}
    />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "Base branch" })).toBeDisabled();
  },
};

export const EditWithoutBranches: Story = {
  render: () => (
    <EditPullRequestFormView
      request="pull request"
      forge="GitHub"
      initialTitle="Add dark mode"
      initialBody=""
      initialBase="main"
      headBranch="dark-mode"
      baseRepository={null}
      branches={["main"]}
      branchesError="GitHub didn't answer."
      onSubmit={onSave}
      onCancel={onCancel}
    />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "GitHub didn't answer. You can still save the title and description.",
    );
  },
};
