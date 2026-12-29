import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import { LearnedChangeView } from "../../src/mission/learned-change-view";
import { DiffGroupView, DiffLinesView, DiffLineView } from "../../src/ui/diff-lines-view";

const meta = {
  title: "Mission/Learned change",
  component: LearnedChangeView,
  args: {
    open: true,
    title: "Updated its memory",
    note: "Remembers which command runs the tests.",
    onUndo: fn(),
    onRetry: fn(),
    onClose: fn(),
    children: (
      <DiffLinesView>
        <DiffGroupView>
          <DiffLineView kind="removed" number={1} text="Run the tests with npm." />
          <DiffLineView kind="added" number={1} text="Run the tests with bun." />
        </DiffGroupView>
      </DiffLinesView>
    ),
  },
} satisfies Meta<typeof LearnedChangeView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ args, userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await expect(args.onUndo).toHaveBeenCalled();
  },
};

export const Undone: Story = { args: { note: "This change was undone.", onUndo: undefined } };

export const Loading: Story = {
  args: { title: undefined, onUndo: undefined, children: undefined },
};

export const Failed: Story = {
  args: {
    title: undefined,
    onUndo: undefined,
    children: undefined,
    error: "Studio didn’t answer in time.",
  },
};
