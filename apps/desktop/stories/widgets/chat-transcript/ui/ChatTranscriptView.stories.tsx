import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, type ReactNode } from "react";
import { expect, fn, userEvent, waitFor } from "storybook/test";

import { AgentAvatar } from "../../../../src/renderer/shared/ui/agent-avatar";
import { AgentNameView } from "../../../../src/renderer/widgets/chat-transcript/ui/AgentTracesView";
import {
  AuthorInitialView,
  ChatTranscriptView,
  ChefNoticeView,
  EmptyTranscriptView,
  ErrorNoticeView,
  ExtensionNoticeView,
  InterfaceView,
  InterlocutorDividerView,
  NoAnswerTextView,
  ResponseIssueView,
  RestoringView,
  StatusMessageView,
  WithdrawnInterfaceView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/ChatTranscriptView";
import { Message } from "../../../../src/renderer/widgets/chat-transcript/ui/thread-transcript";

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
        <Message
          from="user"
          label="Ada"
          author={{ name: "Ada", avatar: <AuthorInitialView name="Ada" /> }}
        >
          <p className="text-sm">Keep the sidebar where it was.</p>
        </Message>
        <Message from="assistant" label="Chef">
          <p className="text-sm">The sidebar keeps its scroll position now.</p>
        </Message>
        <InterlocutorDividerView name="Dev">
          <AgentNameView name="Dev" avatar="triangle-ff8a00-round" />
        </InterlocutorDividerView>
        <Message
          from="assistant"
          label="Dev"
          author={{
            name: "Dev",
            avatar: <AgentAvatar avatar="triangle-ff8a00-round" className="size-5.5" />,
          }}
        >
          <p className="text-sm">The tests pass.</p>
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

    await expect(canvas.getByRole("separator", { name: "Now talking with Dev" })).toBeVisible();
  },
};

export const Restoring: Story = { args: { busy: true, children: <RestoringView /> } };

export const Empty: Story = {
  args: { children: <EmptyTranscriptView /> },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "No messages yet" })).toBeVisible();
  },
};

export const Preparing: Story = {
  args: { busy: true, children: <StatusMessageView text="Creating the worktree…" preparing /> },
};

export const Status: Story = {
  args: { children: <StatusMessageView text="You stopped the response." preparing={false} /> },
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

export const Interface: Story = {
  args: {
    children: (
      <>
        <InterfaceView title="Test results" continued={false} expandable>
          <p className="h-160 text-sm">Two suites ran.</p>
        </InterfaceView>
        <WithdrawnInterfaceView title="Release plan" />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Expand" }));
    await expect(canvas.getByRole("button", { name: "Collapse" })).toBeVisible();
    await expect(canvas.getByText("“Release plan” couldn't be shown.")).toBeInTheDocument();
  },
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
