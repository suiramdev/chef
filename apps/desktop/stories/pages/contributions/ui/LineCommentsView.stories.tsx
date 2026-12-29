import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  DraftCommentView,
  LineCommentsView,
  LineWriteBoxView,
} from "../../../../src/renderer/pages/contributions/ui/LineCommentsView";
import {
  ThreadCommentView,
  ThreadConversationView,
} from "../../../../src/renderer/pages/contributions/ui/ReviewThreadView";
import { WriteBoxView } from "../../../../src/renderer/pages/contributions/ui/WriteBoxView";

const edit = fn();
const remove = fn();

const meta = {
  title: "Contributions/Line comments",
  component: LineCommentsView,
  args: {
    children: (
      <DraftCommentView
        author="sam"
        body="Could this be `const`?"
        onEdit={edit}
        onRemove={remove}
      />
    ),
  },
} satisfies Meta<typeof LineCommentsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NotSentYet: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("article", { name: "Comment not sent yet" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    await expect(edit).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Remove" }));
    await expect(remove).toHaveBeenCalledOnce();
  },
};

export const Writing: Story = {
  args: {
    children: (
      <LineWriteBoxView>
        <WriteBoxView
          label="Comment on line 4"
          placeholder="Write a comment"
          body=""
          sendLabel="Add to review"
          busyLabel="Adding…"
          autoFocus
          onBodyChange={fn()}
          onSend={fn()}
          onCancel={fn()}
        />
      </LineWriteBoxView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Comment on line 4" })).toHaveFocus();
  },
};

export const ThreadAndDraft: Story = {
  args: {
    children: (
      <>
        <ThreadConversationView
          canComment
          canResolve
          resolved={false}
          onReply={fn()}
          onResolve={fn()}
        >
          <ThreadCommentView
            author="alex-doe"
            timestamp="2026-03-02T09:00:00Z"
            now={Date.parse("2026-03-02T11:00:00Z")}
            body="This runs twice when the window opens."
          />
        </ThreadConversationView>
        <DraftCommentView
          author="sam"
          body="Could this be `const`?"
          onEdit={fn()}
          onRemove={fn()}
        />
      </>
    ),
  },
};
