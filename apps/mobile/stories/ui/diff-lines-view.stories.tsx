import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  DiffGroupView,
  DiffLinesView,
  DiffLineView,
  LineCount,
} from "../../src/ui/diff-lines-view";
import { Note } from "../../src/ui/list";

const openLine = fn();

const meta = {
  title: "UI/Diff lines",
  component: DiffLinesView,
  args: {
    children: (
      <DiffGroupView>
        <DiffLineView kind="context" number={11} text="export function scale(input: string) {" />
        <DiffLineView kind="removed" number={12} text="  return input * 2;" />
        <DiffLineView kind="added" number={12} text="  return Number(input) * 2;" />
        <DiffLineView kind="context" number={40} text="" gap />
      </DiffGroupView>
    ),
  },
} satisfies Meta<typeof DiffLinesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Commentable: Story = {
  args: {
    children: (
      <>
        <DiffGroupView note={<Note>Should this handle fractions?</Note>}>
          <DiffLineView
            kind="added"
            number={12}
            text="  return Number(input) * 2;"
            onPress={openLine}
          />
        </DiffGroupView>
        <DiffGroupView>
          <DiffLineView kind="context" number={13} text="}" onPress={fn()} />
        </DiffGroupView>
      </>
    ),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /added line 12/ }));
    await expect(openLine).toHaveBeenCalled();
  },
};

export const WithMore: Story = {
  args: { more: 400, onMore: fn() },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Show 400 more lines" }));
    await expect(args.onMore).toHaveBeenCalled();
  },
};

export const Count: Story = { render: () => <LineCount additions={12} deletions={3} /> };
