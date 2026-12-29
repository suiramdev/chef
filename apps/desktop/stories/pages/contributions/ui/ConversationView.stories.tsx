import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  CommentCardView,
  ConversationView,
  OpenButtonView,
} from "../../../../src/renderer/pages/contributions/ui/ConversationView";
import { TimelineEventView } from "../../../../src/renderer/pages/contributions/ui/TimelineEventView";
import { WriteBoxView } from "../../../../src/renderer/pages/contributions/ui/WriteBoxView";

const now = Date.parse("2026-03-10T12:00:00Z");
const toggleOpen = fn();

const meta = {
  title: "Contributions/Conversation",
  component: ConversationView,
  decorators: [
    (Story) => (
      <div className="w-2xl max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    noun: "pull request",
    url: "https://github.com/kitchen-dev/api/pull/42",
    forgeName: "GitHub",
    description: (
      <CommentCardView
        author="alex-doe"
        timestamp="2026-03-08T12:00:00Z"
        now={now}
        role="Contributor"
        body="Opening a mission no longer moves the sidebar.\n\n- Keeps its width\n- Keeps its scroll position"
        reactions={3}
      />
    ),
    children: (
      <>
        <TimelineEventView
          event="review-requested"
          itemKind="pull-request"
          provider="github"
          author="alex-doe"
          viewer="sam"
          detail="sam"
          timestamp="2026-03-08T13:00:00Z"
          now={now}
        />
        <CommentCardView
          author="sam"
          timestamp="2026-03-09T12:00:00Z"
          now={now}
          verb="approved these changes"
          role={null}
          body="Works well on a narrow window too."
        />
      </>
    ),
    writeBox: (
      <WriteBoxView
        label="Comment"
        placeholder="Leave a comment"
        body=""
        sendLabel="Comment"
        busyLabel="Sending…"
        onBodyChange={fn()}
        onSend={fn()}
      >
        <OpenButtonView open noun="pull request" onClick={toggleOpen} />
      </WriteBoxView>
    ),
  },
} satisfies Meta<typeof ConversationView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("article", { name: "Comment by alex-doe" })).toBeVisible();
    await expect(canvas.getByRole("article", { name: "Review by sam" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Close pull request" }));
    await expect(toggleOpen).toHaveBeenCalledOnce();
  },
};

export const Truncated: Story = {
  args: { truncated: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Read all of it on GitHub" })).toBeVisible();
  },
};

export const ReadOnly: Story = {
  args: { writeBox: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("You can’t comment on this pull request.")).toBeVisible();
  },
};

export const NoDescription: Story = {
  args: {
    noun: "issue",
    children: null,
    description: (
      <CommentCardView
        author={null}
        timestamp="2026-03-08T12:00:00Z"
        now={now}
        role={null}
        body=""
        reactions={1}
        empty="No description provided."
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No description provided.")).toBeVisible();
    await expect(canvas.getByRole("article", { name: "Comment by someone" })).toBeVisible();
  },
};

export const Reopening: Story = {
  args: {
    writeBox: <OpenButtonView open={false} noun="issue" busy onClick={fn()} />,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Reopen issue" })).toBeDisabled();
  },
};
