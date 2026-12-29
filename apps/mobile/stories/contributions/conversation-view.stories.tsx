import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  CommentView,
  ConversationLineView,
  ConversationView,
  ReviewThreadView,
  ReviewView,
} from "../../src/contributions/conversation-view";
import { DiffGroupView, DiffLinesView, DiffLineView } from "../../src/ui/diff-lines-view";

const reply = fn();
const resolve = fn();
const send = fn();
const toggle = fn();

const code = (
  <DiffLinesView>
    <DiffGroupView>
      <DiffLineView kind="context" number={11} text="const workers = cpus().length;" />
      <DiffLineView kind="added" number={12} text="const limit = Math.min(workers, 4);" />
    </DiffGroupView>
  </DiffLinesView>
);

const said = <CommentView who="Grace" time="2h" body="Should this limit be a setting?" />;

const meta = {
  title: "Contributions/Conversation",
  component: ConversationView,
  args: {
    description: (
      <CommentView
        who="Ada"
        role="Owner"
        time="3d"
        body="Limits the pool to **four** workers, so the test passes on slow computers."
      />
    ),
    comment: "",
    onComment: fn(),
    onSend: fn(),
    children: (
      <>
        <ConversationLineView icon="git-commit" who="Ada" text="pushed 4f2a91c" time="3d" />
        <ReviewView>
          <ConversationLineView
            icon="done"
            tone="added"
            who="Grace"
            text="approved these changes"
            time="1h"
          />
          <CommentView who="Grace" time="1h" body="Thanks, this reads well." />
        </ReviewView>
        <ConversationLineView icon="agent" who={null} text="unassigned you" time="5m" />
      </>
    ),
  },
} satisfies Meta<typeof ConversationView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Entries: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole("button", { name: "Comment" })).toBeDisabled();
    await userEvent.type(canvas.getByPlaceholderText("Markdown works here"), "S");
    await expect(args.onComment).toHaveBeenCalledWith("S");
  },
};

export const ReadyToSend: Story = {
  args: { comment: "Merging this today." },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Comment" }));
    await expect(args.onSend).toHaveBeenCalled();
  },
};

export const ReadOnly: Story = {
  args: {
    onSend: undefined,
    truncated: true,
    description: <CommentView who={null} time="2w" body="" />,
  },
};

export const Thread: Story = {
  render: () => (
    <ReviewThreadView
      where="src/pool.ts:12"
      open
      code={code}
      reply={null}
      onToggle={fn()}
      onReply={reply}
      onResolve={resolve}
      onSend={fn()}
    >
      {said}
    </ReviewThreadView>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Reply" }));
    await expect(reply).toHaveBeenCalledWith("");
    await userEvent.click(canvas.getByRole("button", { name: "Resolve" }));
    await expect(resolve).toHaveBeenCalled();
  },
};

export const ThreadReply: Story = {
  render: () => (
    <ReviewThreadView
      where="src/pool.ts:12"
      open
      reply="Yes, I’ll add one."
      onToggle={fn()}
      onReply={reply}
      onSend={send}
    >
      {said}
    </ReviewThreadView>
  ),
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByPlaceholderText("Reply")).toHaveFocus();
    await userEvent.click(canvas.getByRole("button", { name: "Reply" }));
    await expect(send).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Cancel" }));
    await expect(reply).toHaveBeenCalledWith(null);
  },
};

export const ThreadResolved: Story = {
  render: () => (
    <ReviewThreadView
      where="src/pool.ts"
      outdated
      resolved
      open={false}
      reply={null}
      onToggle={toggle}
      onSend={fn()}
    >
      {said}
    </ReviewThreadView>
  ),
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByText("Should this limit be a setting?")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Resolved" }));
    await expect(toggle).toHaveBeenCalled();
  },
};
