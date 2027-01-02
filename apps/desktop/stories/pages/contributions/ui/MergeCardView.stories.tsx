import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  MergeButtonView,
  MergeCardView,
  MergeLineButtonView,
  MergeLineView,
  ReadyButtonView,
  SettledView,
} from "../../../../src/renderer/pages/contributions/ui/MergeCardView";

const askToMerge = fn();
const chooseMethod = fn();
const merge = fn();
const showChecks = fn();

const passing = (
  <>
    <MergeLineView state="success" title="Approved" note="By alex-doe" />
    <MergeLineView state="success" title="All checks passed" />
    <MergeLineView state="success" title="No conflicts with main" />
  </>
);

const meta = {
  title: "Contributions/Merge card",
  component: MergeCardView,
  decorators: [
    (Story) => (
      <div className="w-76">
        <Story />
      </div>
    ),
  ],
  args: {
    children: passing,
    action: (
      <MergeButtonView
        reference="#42"
        baseBranch="main"
        methods={["squash", "merge", "rebase"]}
        method="squash"
        confirming={false}
        onMethodChange={chooseMethod}
        onConfirmingChange={askToMerge}
        onMerge={fn()}
      />
    ),
  },
} satisfies Meta<typeof MergeCardView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Squash and merge" }));
    await expect(askToMerge).toHaveBeenCalledWith(true);
    await userEvent.click(canvas.getByRole("button", { name: "Choose how to merge" }));
    await expect(await screen.findAllByRole("menuitemradio")).toHaveLength(3);
    await userEvent.click(screen.getByRole("menuitemradio", { name: /^Rebase/ }));
    await expect(chooseMethod).toHaveBeenCalledWith("rebase");
  },
};

export const Blocked: Story = {
  args: {
    children: (
      <>
        <MergeLineView state="pending" title="Waiting for a review" />
        <MergeLineView state="failure" title="1 check failed" note="Lint">
          <MergeLineButtonView label="Show" onClick={showChecks} />
        </MergeLineView>
      </>
    ),
    action: (
      <MergeButtonView
        reference="#42"
        baseBranch="main"
        methods={["squash"]}
        method="squash"
        blocked
        reason="GitHub blocks merging until a review approves this."
        confirming={false}
        onMethodChange={fn()}
        onConfirmingChange={fn()}
        onMerge={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    const button = canvas.getByRole("button", { name: "Squash and merge" });

    await expect(button).toBeDisabled();
    await expect(button).toHaveAccessibleDescription(
      "GitHub blocks merging until a review approves this.",
    );

    await userEvent.click(canvas.getByRole("button", { name: "Show" }));
    await expect(showChecks).toHaveBeenCalledOnce();
  },
};

export const Confirming: Story = {
  args: {
    action: (
      <MergeButtonView
        reference="#42"
        baseBranch="main"
        methods={["squash", "merge"]}
        method="squash"
        quiet
        warning="1 check failed."
        confirming
        onMethodChange={fn()}
        onConfirmingChange={fn()}
        onMerge={merge}
      />
    ),
  },
  play: async () => {
    const dialog = await screen.findByRole("alertdialog", { name: "Merge #42 into main?" });

    await expect(dialog).toHaveAccessibleDescription(/^1 check failed\./);
    await userEvent.click(screen.getByRole("button", { name: /^Squash/ }));
    await expect(merge).toHaveBeenCalledOnce();
  },
};

export const Merging: Story = {
  args: {
    action: (
      <MergeButtonView
        reference="#42"
        baseBranch="main"
        methods={["merge"]}
        method="merge"
        confirming
        merging
        onMethodChange={fn()}
        onConfirmingChange={fn()}
        onMerge={fn()}
      />
    ),
  },
  play: async () => {
    await expect(
      await screen.findByRole("button", { name: "Create a merge commit" }),
    ).toBeDisabled();
  },
};

export const MergeFailed: Story = {
  args: {
    action: (
      <MergeButtonView
        reference="#42"
        baseBranch="main"
        methods={["merge"]}
        method="merge"
        confirming
        error="The branch changed. Refresh and try again."
        onMethodChange={fn()}
        onConfirmingChange={fn()}
        onMerge={fn()}
      />
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("alert")).toBeInTheDocument();
  },
};

export const Draft: Story = { args: { action: <ReadyButtonView onClick={fn()} /> } };

export const MarkingReady: Story = { args: { action: <ReadyButtonView busy onClick={fn()} /> } };

export const ReadyFailed: Story = {
  args: {
    action: <ReadyButtonView error="GitHub took too long to answer." onClick={fn()} />,
  },
};

export const Merged: Story = {
  render: () => <SettledView kind="pull-request" state="merged" note="Into main" />,
};

export const ClosedIssue: Story = { render: () => <SettledView kind="issue" state="closed" /> };
