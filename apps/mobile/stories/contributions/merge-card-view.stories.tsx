import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  MergeCardView,
  MergeLineView,
  MergeSheetView,
} from "../../src/contributions/merge-card-view";
import { Row } from "../../src/ui/list";

const see = fn();
const resolve = fn();
const merge = fn();

const meta = {
  title: "Contributions/Merge card",
  component: MergeCardView,
  args: {
    action: "merge",
    onReady: fn(),
    onMerge: fn(),
    children: (
      <>
        <MergeLineView state="success" title="All checks passed" />
        <MergeLineView state="success" title="Approved" note="Ada approved" />
        <MergeLineView state="success" title="No conflicts with main" />
      </>
    ),
  },
} satisfies Meta<typeof MergeCardView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Mergeable: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Merge" }));
    await expect(args.onMerge).toHaveBeenCalled();
  },
};

export const Blocked: Story = {
  args: {
    disabled: true,
    note: "Resolve the conflicts before you merge.",
    children: (
      <>
        <MergeLineView state="failure" title="1 check failed" note="lint" onSee={see} />
        <MergeLineView state="pending" title="Waiting for a review" note="Ada asked to review" />
        <MergeLineView state="failure" title="Conflicts with main" onResolve={resolve} />
      </>
    ),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "See" }));
    await expect(see).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Resolve" }));
    await expect(resolve).toHaveBeenCalled();
    await expect(canvas.getByRole("button", { name: "Merge" })).toBeDisabled();
  },
};

export const DraftPullRequest: Story = {
  args: { action: "ready" },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Ready for review" }));
    await expect(args.onReady).toHaveBeenCalled();
  },
};

export const ReadOnly: Story = { args: { action: undefined } };

export const Confirming: Story = {
  args: {
    sheet: (
      <MergeSheetView
        open
        title="Merge #128 into main?"
        action="Squash and merge"
        note="Merging can’t be undone from Chef."
        onMerge={merge}
        onClose={fn()}
      >
        <Row title="Squash and merge" detail="One commit on main" trail="check" onPress={fn()} />
        <Row title="Rebase and merge" detail="Every commit on main" onPress={fn()} />
      </MergeSheetView>
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Squash and merge" }));
    await expect(merge).toHaveBeenCalled();
  },
};
