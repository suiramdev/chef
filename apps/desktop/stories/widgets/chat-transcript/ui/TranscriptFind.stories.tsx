import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, type ReactNode } from "react";
import { expect, fn, userEvent, waitFor } from "storybook/test";

import { TranscriptFind } from "../../../../src/renderer/widgets/chat-transcript/ui/TranscriptFind";

function Conversation({
  onLeaveLiveEdge,
  children,
}: {
  onLeaveLiveEdge(): void;
  children: ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const leaveLiveEdge = useRef<(() => void) | null>(onLeaveLiveEdge);

  return (
    <div className="relative h-48 w-xl">
      <TranscriptFind viewportRef={viewport} leaveLiveEdge={leaveLiveEdge} />
      <div
        ref={viewport}
        role="region"
        aria-label="Conversation transcript"
        tabIndex={0}
        className="h-full overflow-y-auto pt-16 text-body"
      >
        {children}
      </div>
    </div>
  );
}

const meta = {
  title: "Chat transcript/Find in conversation",
  component: Conversation,
  args: {
    onLeaveLiveEdge: fn(),
    children: <p>The sidebar loses its place. Keep the sidebar where it was.</p>,
  },
} satisfies Meta<typeof Conversation>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Find: Story = {
  play: async ({ canvas }) => {
    const transcript = canvas.getByRole("region", { name: "Conversation transcript" });

    transcript.focus();
    await userEvent.keyboard("{Meta>}f{/Meta}");

    const input = await canvas.findByRole("textbox", { name: "Find in conversation" });

    await expect(input).toHaveFocus();
    await userEvent.type(input, "sidebar");
    await waitFor(() => expect(canvas.getByRole("status")).toHaveTextContent("1 of 2"));
  },
};

export const Closed: Story = {
  play: async ({ canvas }) => {
    const transcript = canvas.getByRole("region", { name: "Conversation transcript" });

    transcript.focus();
    await userEvent.keyboard("{Meta>}f{/Meta}");
    await canvas.findByRole("textbox", { name: "Find in conversation" });
    await userEvent.keyboard("{Escape}");
    await expect(
      canvas.queryByRole("textbox", { name: "Find in conversation" }),
    ).not.toBeInTheDocument();

    await expect(transcript).toHaveFocus();
  },
};
