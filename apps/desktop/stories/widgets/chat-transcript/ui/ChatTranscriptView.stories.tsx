import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, type ReactNode } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import {
  ChatTranscriptView,
  ChefNoticeView,
  EmptyTranscriptView,
  ErrorNoticeView,
  ExtensionNoticeView,
  NoAnswerTextView,
  ResponseIssueView,
  RestoringView,
  WithdrawnInterfaceView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/ChatTranscriptView";
import { MessageActions } from "../../../../src/renderer/widgets/chat-transcript/ui/MessageActions";
import { Message } from "../../../../src/renderer/widgets/chat-transcript/ui/thread-transcript";

const chooseModel = fn();

function Transcript({ busy, children }: { busy: boolean; children: ReactNode }) {
  const viewport = useRef<HTMLElement | null>(null);
  const leaveLiveEdge = useRef<(() => void) | null>(null);

  return (
    <div className="h-112 w-2xl">
      <ChatTranscriptView
        busy={busy}
        viewportRef={viewport}
        leaveLiveEdgeRef={leaveLiveEdge}
        onFollowChange={fn()}
      >
        {children}
      </ChatTranscriptView>
    </div>
  );
}

const meta = {
  title: "Chat transcript/Transcript",
  component: Transcript,
  args: {
    busy: false,
    children: (
      <>
        <Message from="user" label="Ada">
          <p className="text-body">Keep the sidebar where it was.</p>
        </Message>
        <Message from="assistant" label="Chef">
          <p className="text-body">The sidebar keeps its scroll position now.</p>
        </Message>
      </>
    ),
  },
} satisfies Meta<typeof Transcript>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Conversation: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("log", { name: "Messages" })).toHaveAttribute(
      "aria-busy",
      "false",
    );
  },
};

const sentAt = "2026-07-14T09:30:00.000Z";

export const ConsecutiveMessages: Story = {
  args: {
    children: (
      <>
        <Message
          from="user"
          label="You"
          actions={
            <MessageActions
              text="Keep the sidebar where it was."
              createdAt={sentAt}
              align="end"
              onReply={fn()}
              rewind={{ role: "user", disabledReason: null, onRewind: async () => true }}
            />
          }
        >
          <p className="text-body">Keep the sidebar where it was.</p>
        </Message>
        <Message
          from="user"
          label="You"
          actions={<MessageActions text="Thanks" createdAt={sentAt} align="end" onReply={fn()} />}
        >
          <p className="text-body">Thanks</p>
        </Message>
        <Message
          from="assistant"
          label="Chef"
          actions={
            <MessageActions
              text="Done."
              createdAt={sentAt}
              align="start"
              onReply={fn()}
              fork={{ disabledReason: null, onFork: async () => {} }}
            />
          }
        >
          <p className="text-body">Done.</p>
        </Message>
        <Message
          from="assistant"
          label="Chef"
          actions={
            <MessageActions
              text="The sidebar keeps its scroll position now."
              createdAt={sentAt}
              align="start"
              onReply={fn()}
              fork={{ disabledReason: null, onFork: async () => {} }}
            />
          }
        >
          <p className="text-body">
            The sidebar keeps its scroll position now. It saves the position when you leave a
            mission, and restores it before the list is painted, so nothing jumps when you come
            back.
          </p>
        </Message>
        <Message
          from="assistant"
          label="Chef"
          actions={
            <MessageActions
              text="The tests pass."
              createdAt={sentAt}
              align="start"
              onReply={fn()}
              fork={{ disabledReason: null, onFork: async () => {} }}
            />
          }
        >
          <p className="text-body">The tests pass, and the change is ready for review.</p>
        </Message>
      </>
    ),
  },
  play: async ({ canvas }) => {
    const [answer] = canvas.getAllByRole("article", { name: "Chef message" });

    if (!answer) throw new Error("Expected an answer");
    const reply = within(answer).getByRole("button", { name: "Reply" });

    reply.focus();
    await waitFor(() =>
      expect(within(answer).getByRole("toolbar", { name: "Message actions" })).toHaveStyle({
        opacity: "1",
      }),
    );
  },
};

export const Restoring: Story = { args: { busy: true, children: <RestoringView /> } };

export const Empty: Story = {
  args: { children: <EmptyTranscriptView /> },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "No messages yet" })).toBeVisible();
  },
};

export const NoAnswer: Story = {
  args: {
    children: (
      <>
        <NoAnswerTextView live />
        <NoAnswerTextView live={false} />
      </>
    ),
  },
};

export const WithdrawnInterface: Story = {
  args: { children: <WithdrawnInterfaceView title="Release plan" /> },
};

export const Notices: Story = {
  args: {
    children: (
      <>
        <ErrorNoticeView text="The connector is offline." />
        <ChefNoticeView text="Chef made the conversation shorter to fit the model." />
        <ExtensionNoticeView source="Formatter" level="warning" text="Two files were skipped." />
        <ExtensionNoticeView source={null} level="note" text="The cache is warm." />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Formatter reported a warning" }));
    await waitFor(async () =>
      expect(await canvas.findByText("Two files were skipped.")).toBeVisible(),
    );

    await expect(
      canvas.getByRole("button", { name: "An extension reported a note" }),
    ).toBeVisible();
  },
};

export const ResponseFailed: Story = {
  args: { children: <ResponseIssueView issue="failed" message="The model is overloaded." /> },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Response failed" })).toBeVisible();
    await userEvent.click(canvas.getByText("Error details"));
    await expect(canvas.getByText("The model is overloaded.")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Retry thread" })).not.toBeInTheDocument();
  },
};

export const StoppedByAPlanLimit: Story = {
  args: {
    children: (
      <ResponseIssueView
        issue="failed"
        explained
        message="Claude reached its weekly limit. Resets Mon 18:00."
        onChooseModel={chooseModel}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/^Claude reached its weekly limit/)).toBeVisible();
    await expect(canvas.queryByText("Error details")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Choose another model" }));
    await expect(chooseModel).toHaveBeenCalledOnce();
  },
};

export const ResponseInterrupted: Story = {
  args: { children: <ResponseIssueView issue="interrupted" /> },
};

export const HistoryUnavailable: Story = {
  args: {
    children: (
      <ResponseIssueView
        issue="unavailable"
        error="The server closed the connection."
        onRetry={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Retry thread" })).toBeEnabled();
  },
};
