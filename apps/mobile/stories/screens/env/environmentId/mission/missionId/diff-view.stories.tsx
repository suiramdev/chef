import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  DiffScreenView,
  DiffStatusView,
  DiscardFileView,
} from "../../../../../../src/screens/env/environmentId/mission/missionId/diff-view";
import {
  DiffGroupView,
  DiffLinesView,
  DiffLineView,
} from "../../../../../../src/ui/diff-lines-view";

const discard = fn();
const retry = fn();

const meta = {
  title: "Screens/Mission/Diff",
  component: DiffScreenView,
  args: {
    path: "src/workers/pool.ts",
    additions: 1,
    deletions: 1,
    stage: "Stage",
    steps: true,
    onNext: fn(),
    onStage: fn(),
    onOpen: fn(),
    onDiscard: fn(),
    children: (
      <DiffLinesView>
        <DiffGroupView>
          <DiffLineView kind="context" number={11} text="const workers = cpus().length;" />
          <DiffLineView kind="removed" number={12} text="const limit = workers;" />
          <DiffLineView kind="added" number={12} text="const limit = Math.min(workers, 4);" />
        </DiffGroupView>
      </DiffLinesView>
    ),
  },
} satisfies Meta<typeof DiffScreenView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NotStaged: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole("button", { name: "Previous file" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Next file" }));
    await expect(args.onNext).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Stage" }));
    await expect(args.onStage).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Discard" }));
    await expect(args.onDiscard).toHaveBeenCalled();
  },
};

export const Staged: Story = {
  args: { path: "README.md", stage: "Unstage", steps: false, onDiscard: undefined },
};

export const Conflicted: Story = {
  args: { stage: "Mark resolved", staging: true, busy: true, onDiscard: undefined },
};

export const ReadOnly: Story = { args: { onStage: undefined, onDiscard: undefined } };

export const Loading: Story = {
  args: { children: <DiffStatusView state="loading" onRetry={fn()} /> },
};

export const NotText: Story = {
  args: { children: <DiffStatusView state="not-text" onRetry={fn()} /> },
};

export const NoTextChanges: Story = {
  args: { children: <DiffStatusView state="unchanged" onRetry={fn()} /> },
};

export const Failed: Story = {
  args: {
    children: <DiffStatusView state="failed" error="Studio didn’t answer." onRetry={retry} />,
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(retry).toHaveBeenCalled();
  },
};

export const Discarding: Story = {
  args: {
    sheet: <DiscardFileView open name="pool.ts" onDiscard={discard} onClose={fn()} />,
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Discard changes" }));
    await expect(discard).toHaveBeenCalled();
  },
};

export const DeletingNewFile: Story = {
  args: {
    sheet: <DiscardFileView open name="notes.md" untracked onDiscard={fn()} onClose={fn()} />,
  },
};
