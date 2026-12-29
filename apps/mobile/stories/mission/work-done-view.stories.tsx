import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { WorkDoneView } from "../../src/mission/work-done-view";

const meta = {
  title: "Mission/Work done",
  component: WorkDoneView,
  args: {
    text: "Work finished",
    action: "Open PR",
    asks: true,
    manual: "Create the pull request manually",
    onAction: fn(),
    onManual: fn(),
    onDismiss: fn(),
  },
} satisfies Meta<typeof WorkDoneView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NoPullRequest: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open PR" }));
    await expect(args.onAction).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Create the pull request manually" }));
    await expect(args.onManual).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Close suggestion" }));
    await expect(args.onDismiss).toHaveBeenCalled();
  },
};

export const Waiting: Story = { args: { disabled: true, manualDisabled: true } };

export const OpenPullRequest: Story = {
  args: {
    text: "Work finished. Pull request #128 is open.",
    open: true,
    action: "Review",
    asks: false,
    manual: undefined,
  },
};

export const DraftPullRequest: Story = {
  args: {
    text: "Work finished. Pull request #128 is a draft.",
    action: "Review",
    asks: false,
    manual: undefined,
  },
};

export const Conflicts: Story = {
  args: {
    text: "Work finished in chef. Pull request #128 has conflicts.",
    open: true,
    action: "Fix conflicts",
    manual: undefined,
  },
};
