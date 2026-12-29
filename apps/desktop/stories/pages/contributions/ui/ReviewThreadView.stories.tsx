import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  ReviewThreadView,
  ThreadCommentView,
  ThreadConversationView,
} from "../../../../src/renderer/pages/contributions/ui/ReviewThreadView";
import { WriteBoxView } from "../../../../src/renderer/pages/contributions/ui/WriteBoxView";

const now = Date.parse("2026-03-02T11:00:00Z");
const reply = fn();
const resolve = fn();

const question = (
  <ThreadCommentView
    author="alex-doe"
    timestamp="2026-03-02T09:00:00Z"
    now={now}
    body="This runs twice when the window opens."
  />
);

const meta = {
  title: "Contributions/Review thread",
  component: ReviewThreadView,
  args: {
    path: "src/greet.ts",
    line: 2,
    diff: '@@ -1,3 +1,3 @@\n export function greet() {\n-  hello();\n+  hello("Sam");\n }',
    outdated: false,
    resolved: false,
    children: (
      <ThreadConversationView
        canComment
        canResolve
        resolved={false}
        onReply={reply}
        onResolve={resolve}
      >
        {question}
        <ThreadCommentView
          author="sam"
          timestamp="2026-03-02T10:40:00Z"
          now={now}
          body="Good catch, fixed."
        />
      </ThreadConversationView>
    ),
  },
} satisfies Meta<typeof ReviewThreadView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("article", { name: "Thread on src/greet.ts" })).toBeVisible();
    await expect(canvas.getByText("2h ago")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Reply" }));
    await expect(reply).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Resolve" }));
    await expect(resolve).toHaveBeenCalledOnce();
  },
};

export const Replying: Story = {
  args: {
    children: (
      <ThreadConversationView
        canComment
        canResolve
        resolved={false}
        replyBox={
          <WriteBoxView
            label="Reply"
            placeholder="Write a reply"
            body="Good catch, fixed."
            sendLabel="Reply"
            busyLabel="Sending…"
            onBodyChange={fn()}
            onSend={fn()}
            onCancel={fn()}
          />
        }
        onReply={fn()}
        onResolve={fn()}
      >
        {question}
      </ThreadConversationView>
    ),
  },
};

export const Resolved: Story = {
  args: {
    outdated: true,
    resolved: true,
    children: (
      <ThreadConversationView canComment canResolve resolved onReply={fn()} onResolve={fn()}>
        {question}
      </ThreadConversationView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Unresolve" })).toBeVisible();
  },
};

export const Resolving: Story = {
  args: {
    children: (
      <ThreadConversationView
        canComment={false}
        canResolve
        resolved={false}
        resolving
        onReply={fn()}
        onResolve={fn()}
      >
        {question}
      </ThreadConversationView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Resolve" })).toBeDisabled();
  },
};

export const WithoutFile: Story = {
  args: {
    path: null,
    line: null,
    diff: null,
    children: (
      <ThreadConversationView
        canComment={false}
        canResolve={false}
        resolved={false}
        onReply={fn()}
        onResolve={fn()}
      >
        <ThreadCommentView
          author={null}
          timestamp="2026-03-02T09:00:00Z"
          now={now}
          body="Thanks for this."
        />
      </ThreadConversationView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("article", { name: "Thread" })).toBeVisible();
  },
};
