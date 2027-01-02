import { MessageScroller } from "@chef/ui/agentui/message-scroller";
import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Activity, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { expect, userEvent, waitFor, within } from "storybook/test";

const turns = [
  "What should the first release include?",
  "Start with the smallest workflow that still feels complete. Keep the thread, its activity, and the next action together.",
  "Include streaming and recovery states too.",
  "The viewport should follow new content at the live edge. When a reader moves away, leave their reading position alone.",
  "How should we present tool results?",
  "Keep results close to the action that produced them. Show the actual output rather than inventing a summary or a successful result.",
  "What about actions that need confirmation?",
  "Pause the run, explain the impact, and ask before continuing. Keyboard navigation must leave every control reachable.",
  "Can the transcript stay easy to navigate, including very long labels such as repository/workspaces/thread/navigation/reader-owned-position?",
  "Use the rail to jump between turns without losing your place. Returning to the last turn resumes following new output.",
];

// SAFETY: a later sibling, so its layout effect reads the position the scroller set before the browser paints each reveal.
function FirstFrame({ viewport }: { viewport: RefObject<HTMLElement | null> }) {
  const output = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const node = viewport.current;

    if (!node || !output.current) return;

    output.current.dataset.distance = String(Math.round(distanceFromEnd(node)));
    output.current.dataset.scrollTop = String(Math.round(node.scrollTop));
  }, [viewport]);

  return <span ref={output} data-testid="first-frame" hidden />;
}

function Thread({
  smooth = false,
  short = false,
  hideWith = "parking",
}: {
  smooth?: boolean;
  short?: boolean;
  hideWith?: "parking" | "activity";
}) {
  const viewport = useRef<HTMLElement>(null);
  const [chunks, setChunks] = useState(0);
  const [following, setFollowing] = useState(true);
  const [compact, setCompact] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [review, setReview] = useState(0);
  const earlierResponse = useRef<HTMLElement>(null);
  const [host] = useState(() => document.createElement("div"));
  const parking = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const messages = short ? turns.slice(0, 2) : turns;

  const parked = hidden && hideWith === "parking";

  useLayoutEffect(() => {
    (parked ? parking.current : slot.current)?.append(host);

    return () => host.remove();
  }, [parked, host]);

  useLayoutEffect(() => {
    if (!review) return;
    const target = earlierResponse.current;
    target?.scrollIntoView({ block: "start", behavior: "instant" });
    target?.focus({ preventScroll: true });
  }, [review]);

  return (
    <div className="grid w-full max-w-xl gap-3">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setChunks((count) => count + 1)}>Deliver next chunk</Button>
        <Button variant="outline" onClick={() => setCompact((value) => !value)}>
          Resize transcript
        </Button>
        <Button variant="outline" onClick={() => setHidden((value) => !value)}>
          {hidden ? "Show transcript" : "Hide transcript"}
        </Button>
        {!short && (
          <Button
            variant="outline"
            onClick={() => {
              setHidden(false);
              setCompact(true);
              setReview((count) => count + 1);
            }}
          >
            Review earlier response
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() =>
            viewport.current?.scrollTo({ top: viewport.current.scrollHeight, behavior: "instant" })
          }
        >
          Jump to latest
        </Button>
      </div>
      <p role="status">{following ? "Following latest output" : "Reading earlier messages"}</p>
      <div ref={parking} hidden inert />
      <div ref={slot} />
      {createPortal(
        <Activity mode={hidden && hideWith === "activity" ? "hidden" : "visible"}>
          <MessageScroller
            navigation="rail"
            label="Conversation transcript"
            smooth={smooth}
            onFollowChange={setFollowing}
            viewportRef={viewport}
            className={compact ? "h-64" : "h-96"}
            contentClassName="grid gap-6 p-4"
            contentProps={{ "aria-label": "Messages" }}
          >
            {messages.map((text, index) => (
              <article
                key={text}
                data-slot="message"
                data-from={index % 2 === 0 ? "user" : "assistant"}
                aria-label={`Message ${index + 1}`}
                className="min-w-0 flex flex-col gap-3 wrap-anywhere"
              >
                <p className="text-body weight-semibold">{index % 2 === 0 ? "You" : "Assistant"}</p>
                <p data-slot="message-content">{text}</p>
                {index === messages.length - 1
                  ? Array.from({ length: chunks }, (_, chunk) => (
                      <p key={chunk}>
                        Received chunk {chunk + 1}. This new content increases the actual response
                        height. The reader can keep reviewing an earlier turn while this response
                        grows.
                      </p>
                    ))
                  : null}
                {(index === 3 || index === messages.length - 1) && (
                  <details>
                    <summary ref={index === 3 ? earlierResponse : undefined}>
                      {index === 3 ? "Earlier response details" : "Latest response details"}
                    </summary>
                    <p>Review the response context before choosing your next action.</p>
                  </details>
                )}
              </article>
            ))}
          </MessageScroller>
          {hideWith === "activity" && <FirstFrame viewport={viewport} />}
        </Activity>,
        host,
      )}
    </div>
  );
}

const meta = {
  title: "Agents/Message Scroller",
  component: MessageScroller,
  render: () => <Thread />,
} satisfies Meta<typeof MessageScroller>;

export default meta;

type Story = StoryObj<typeof meta>;

function distanceFromEnd(viewport: HTMLElement) {
  return viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
}

export const ReaderOwnedScroll: Story = {
  play: async ({ canvas }) => {
    const viewport = canvas.getByRole("region", { name: "Conversation transcript" });
    const rail = within(canvas.getByRole("navigation", { name: "Message navigation" }));
    await waitFor(() => expect(distanceFromEnd(viewport)).toBeLessThan(2));
    await userEvent.click(canvas.getByRole("button", { name: "Deliver next chunk" }));
    await waitFor(() => expect(distanceFromEnd(viewport)).toBeLessThan(2));

    const earlier = await rail.findByRole("button", { name: "Go to user message 5 of 10" });
    earlier.focus();
    await userEvent.keyboard("{Enter}");
    await expect(earlier).toHaveFocus();
    await waitFor(() => expect(earlier).toHaveAttribute("aria-current", "location"));
    await expect(canvas.getByRole("status")).toHaveTextContent("Reading earlier messages");
    const readingPosition = viewport.scrollTop;
    await userEvent.click(canvas.getByRole("button", { name: "Deliver next chunk" }));
    await waitFor(() => expect(canvas.getByText(/Received chunk 2\./)).toBeInTheDocument());
    await expect(viewport.scrollTop).toBe(readingPosition);
    await userEvent.click(canvas.getByRole("button", { name: "Resize transcript" }));
    await expect(viewport.scrollTop).toBe(readingPosition);

    const latest = rail.getByRole("button", { name: "Go to assistant message 10 of 10" });
    latest.focus();
    await userEvent.keyboard(" ");
    await expect(latest).toHaveFocus();
    await waitFor(() => expect(latest).toHaveAttribute("aria-current", "location"));
    await expect(distanceFromEnd(viewport)).toBeLessThan(2);
    await expect(canvas.getByRole("status")).toHaveTextContent("Following latest output");
  },
};

export const ResizeAndRestore: Story = {
  play: async ({ canvas }) => {
    const viewport = canvas.getByRole("region", { name: "Conversation transcript" });
    await waitFor(() => expect(distanceFromEnd(viewport)).toBeLessThan(2));
    await userEvent.click(canvas.getByRole("button", { name: "Resize transcript" }));
    await waitFor(() => expect(distanceFromEnd(viewport)).toBeLessThan(2));
    await userEvent.click(canvas.getByRole("button", { name: "Hide transcript" }));
    await expect(
      canvas.queryByRole("region", { name: "Conversation transcript" }),
    ).not.toBeInTheDocument();

    await userEvent.click(canvas.getByRole("button", { name: "Deliver next chunk" }));
    await userEvent.click(canvas.getByRole("button", { name: "Show transcript" }));
    await waitFor(() => expect(distanceFromEnd(viewport)).toBeLessThan(2));
    await expect(canvas.getByRole("status")).toHaveTextContent("Following latest output");
    const earlier = await canvas.findByRole("button", { name: "Go to user message 5 of 10" });
    earlier.focus();
    await userEvent.keyboard("{Enter}");
    const readingPosition = viewport.scrollTop;
    await expect(readingPosition).toBeGreaterThan(0);
    await userEvent.click(canvas.getByRole("button", { name: "Hide transcript" }));
    await userEvent.click(canvas.getByRole("button", { name: "Deliver next chunk" }));
    await userEvent.click(canvas.getByRole("button", { name: "Show transcript" }));
    await waitFor(() => expect(viewport.scrollTop).toBe(readingPosition));
    await expect(canvas.getByRole("status")).toHaveTextContent("Reading earlier messages");
    await userEvent.click(canvas.getByRole("button", { name: "Deliver next chunk" }));
    await expect(viewport.scrollTop).toBe(readingPosition);
  },
};

export const KeyboardWithSmoothDefault: Story = {
  render: () => <Thread smooth />,
  play: async ({ canvas }) => {
    const viewport = canvas.getByRole("region", { name: "Conversation transcript" });
    const first = await canvas.findByRole("button", { name: "Go to user message 1 of 10" });
    first.focus();
    await userEvent.keyboard("{Enter}");
    await expect(viewport.scrollTop).toBe(0);
    await expect(first).toHaveFocus();
    await expect(first).toHaveAttribute("aria-current", "location");
    const last = canvas.getByRole("button", { name: "Go to assistant message 10 of 10" });
    last.focus();
    await userEvent.keyboard("{Enter}");
    await expect(distanceFromEnd(viewport)).toBeLessThan(2);
    await expect(last).toHaveFocus();
  },
};

export const ShortTranscriptNavigation: Story = {
  render: () => <Thread short />,
  play: async ({ canvas }) => {
    const viewport = canvas.getByRole("region", { name: "Conversation transcript" });
    const first = await canvas.findByRole("button", { name: "Go to user message 1 of 2" });
    const latest = canvas.getByRole("button", { name: "Go to assistant message 2 of 2" });
    await expect(viewport.scrollHeight - viewport.clientHeight).toBeLessThan(2);

    first.focus();
    await userEvent.keyboard(" ");
    await expect(first).toHaveFocus();
    await expect(viewport.scrollTop).toBe(0);
    await expect(canvas.getByRole("status")).toHaveTextContent("Following latest output");

    await userEvent.click(canvas.getByRole("button", { name: "Resize transcript" }));
    await waitFor(() => expect(viewport.scrollHeight - viewport.clientHeight).toBeLessThan(2));
    await expect(first).toBeVisible();
    await expect(latest).toBeVisible();
    await expect(canvas.getByRole("status")).toHaveTextContent("Following latest output");
    first.focus();
    await userEvent.tab();
    await expect(latest).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(viewport.scrollTop).toBe(0);
    await expect(canvas.getByRole("status")).toHaveTextContent("Following latest output");

    await userEvent.click(canvas.getByRole("button", { name: "Resize transcript" }));
    first.focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(canvas.getByRole("button", { name: "Deliver next chunk" }));
    await waitFor(() => expect(canvas.getByText(/Received chunk 1\./)).toBeInTheDocument());
    await expect(distanceFromEnd(viewport)).toBeLessThan(2);
    await expect(canvas.getByRole("status")).toHaveTextContent("Following latest output");
    await expect(first).toBeVisible();
    await expect(latest).toBeVisible();
  },
};

export const FocusedDescendantsPreserveReaderIntent: Story = {
  play: async ({ canvas }) => {
    const viewport = canvas.getByRole("region", { name: "Conversation transcript" });
    await waitFor(() => expect(distanceFromEnd(viewport)).toBeLessThan(2));
    await userEvent.click(canvas.getByRole("button", { name: "Hide transcript" }));
    await userEvent.click(canvas.getByRole("button", { name: "Review earlier response" }));
    const earlier = canvas.getByText("Earlier response details", { exact: true });
    await expect(earlier).toHaveFocus();
    await expect(canvas.getByRole("status")).toHaveTextContent("Reading earlier messages");
    const readingPosition = viewport.scrollTop;
    await userEvent.click(canvas.getByRole("button", { name: "Deliver next chunk" }));
    await waitFor(() => expect(canvas.getByText(/Received chunk 1\./)).toBeInTheDocument());
    await expect(viewport.scrollTop).toBe(readingPosition);
    const height = viewport.clientHeight;
    await userEvent.click(canvas.getByRole("button", { name: "Resize transcript" }));
    await waitFor(() => expect(viewport.clientHeight).not.toBe(height));
    await expect(viewport.scrollTop).toBe(readingPosition);
    await userEvent.click(canvas.getByRole("button", { name: "Jump to latest" }));
    await waitFor(() => expect(distanceFromEnd(viewport)).toBeLessThan(2));
    const latest = canvas.getByText("Latest response details", { exact: true });
    latest.focus();
    await expect(latest).toHaveFocus();
    await waitFor(() =>
      expect(canvas.getByRole("status")).toHaveTextContent("Following latest output"),
    );

    await userEvent.click(canvas.getByRole("button", { name: "Deliver next chunk" }));
    await waitFor(() => expect(canvas.getByText(/Received chunk 2\./)).toBeInTheDocument());
    await waitFor(() => expect(distanceFromEnd(viewport)).toBeLessThan(2));
    await expect(canvas.getByRole("status")).toHaveTextContent("Following latest output");
  },
};

export const ActivityRevealKeepsPosition: Story = {
  render: () => <Thread hideWith="activity" />,
  play: async ({ canvas }) => {
    const viewport = canvas.getByRole("region", { name: "Conversation transcript" });
    const shown = canvas.getByTestId("first-frame");
    await waitFor(() => expect(distanceFromEnd(viewport)).toBeLessThan(2));

    await userEvent.click(canvas.getByRole("button", { name: "Hide transcript" }));
    await expect(viewport).not.toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Deliver next chunk" }));
    await userEvent.click(canvas.getByRole("button", { name: "Show transcript" }));
    await expect(Number(shown.dataset.distance)).toBeLessThan(2);
    await expect(canvas.getByRole("status")).toHaveTextContent("Following latest output");

    const earlier = await canvas.findByRole("button", { name: "Go to user message 5 of 10" });
    earlier.focus();
    await userEvent.keyboard("{Enter}");
    const readingPosition = viewport.scrollTop;
    await expect(readingPosition).toBeGreaterThan(0);
    await userEvent.click(canvas.getByRole("button", { name: "Hide transcript" }));
    await userEvent.click(canvas.getByRole("button", { name: "Deliver next chunk" }));
    await userEvent.click(canvas.getByRole("button", { name: "Show transcript" }));
    await expect(Number(shown.dataset.scrollTop)).toBeCloseTo(readingPosition, 0);
    await expect(viewport.scrollTop).toBe(readingPosition);
    await expect(canvas.getByRole("status")).toHaveTextContent("Reading earlier messages");
  },
};

const longReply = Array.from(
  { length: 40 },
  (_, index) =>
    `Paragraph ${index + 1} explains   one more   step of the plan,\n  with spacing the preview collapses.`,
);

function LongReplyThread() {
  const [chunks, setChunks] = useState(0);

  return (
    <div className="grid w-full max-w-xl gap-3">
      <Button onClick={() => setChunks((count) => count + 1)}>Deliver next chunk</Button>
      <MessageScroller
        navigation="rail"
        label="Conversation transcript"
        smooth={false}
        className="h-96"
        contentClassName="grid gap-6 p-4"
      >
        <article data-slot="message" data-from="user" className="min-w-0">
          <p data-slot="message-content">How should the release ship?</p>
        </article>
        <article data-slot="message" data-from="assistant" className="min-w-0">
          <div data-slot="message-content">
            {longReply.map((text) => (
              <p key={text}>
                <strong>Note.</strong> {text}
              </p>
            ))}
            {Array.from({ length: chunks }, (_, chunk) => (
              <p key={chunk}>Streamed chunk {chunk + 1}.</p>
            ))}
          </div>
        </article>
      </MessageScroller>
    </div>
  );
}

function fullTextPreview(text: string, response?: string) {
  const truncate = (value: string, limit: number) => {
    if (value.length <= limit) return value;
    const excerpt = value.slice(0, limit);
    const boundary = excerpt.lastIndexOf(" ");

    return `${excerpt.slice(0, boundary > limit * 0.65 ? boundary : limit).trim()}…`;
  };

  if (text.length <= 56) return { label: text, description: response && truncate(response, 88) };
  const boundary = text.slice(0, 56).lastIndexOf(" ");
  const end = boundary > 56 * 0.65 ? boundary : 56;

  return {
    label: `${text.slice(0, end).trim()}…`,
    description: truncate(response ?? text.slice(end).trim(), 88),
  };
}

export const LongMessagePreviews: Story = {
  render: () => <LongReplyThread />,
  play: async ({ canvas, canvasElement }) => {
    const collapsed = (slot: Element) => (slot.textContent ?? "").replace(/\s+/g, " ").trim();
    const [question, reply] = [
      ...canvasElement.querySelectorAll('[data-slot="message"] [data-slot="message-content"]'),
    ].map(collapsed);

    const preview = async (name: string) => {
      const item = await canvas.findByRole("button", { name });
      item.focus();
      await waitFor(() =>
        expect(canvasElement.querySelector('[data-slot="preview-rail-title"]')).not.toBeNull(),
      );

      return {
        label: canvasElement.querySelector('[data-slot="preview-rail-title"]')?.textContent,
        description: canvasElement.querySelector('[data-slot="preview-rail-description"]')
          ?.textContent,
      };
    };

    await expect(await preview("Go to user message 1 of 2")).toEqual(
      fullTextPreview(question!, reply),
    );

    await userEvent.click(canvas.getByRole("button", { name: "Deliver next chunk" }));
    await waitFor(() => expect(canvas.getByText("Streamed chunk 1.")).toBeInTheDocument());
    await waitFor(async () =>
      expect(await preview("Go to assistant message 2 of 2")).toEqual(fullTextPreview(reply!)),
    );
  },
};

const historyBatch = 12;

function skipOffscreen(row: HTMLElement | null) {
  row?.style.setProperty("content-visibility", "auto");
  row?.style.setProperty("contain-intrinsic-size", "auto 2rem");
}

function LongHistoryThread() {
  const viewport = useRef<HTMLElement>(null);
  const [batches, setBatches] = useState(1);
  const total = batches * historyBatch;

  return (
    <div className="grid w-full max-w-xl gap-3">
      <Button onClick={() => setBatches((count) => count + 1)}>Load earlier messages</Button>
      <MessageScroller
        navigation="rail"
        label="Conversation transcript"
        smooth={false}
        viewportRef={viewport}
        className="h-96"
        contentClassName="flex flex-col gap-6 p-4"
      >
        <p data-history-edge>Earlier messages</p>
        {Array.from({ length: total }, (_, index) => total - index).map((age) => (
          <article
            key={age}
            data-slot="message"
            data-from={age % 2 === 0 ? "user" : "assistant"}
            aria-label={`Message ${age} from the end`}
            ref={skipOffscreen}
          >
            <p data-slot="message-content" className="h-56">
              Message {age} from the end
            </p>
          </article>
        ))}
      </MessageScroller>
    </div>
  );
}

const nextPaint = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

export const LongHistoryHoldsItsPlace: Story = {
  render: () => <LongHistoryThread />,
  play: async ({ canvas }) => {
    const viewport = canvas.getByRole("region", { name: "Conversation transcript" });
    const row = (age: number) =>
      canvas.getByRole("article", { name: `Message ${age} from the end` });

    await waitFor(() => expect(distanceFromEnd(viewport)).toBeLessThan(2));
    await nextPaint();

    for (let step = 0; step < 6; step++) {
      const { top, bottom } = viewport.getBoundingClientRect();
      const reading = canvas
        .getAllByRole("article")
        .find((article) => article.getBoundingClientRect().bottom > (top + bottom) / 2)!;

      const before = reading.getBoundingClientRect().top;

      viewport.scrollBy({ top: -150, behavior: "instant" });
      await nextPaint();
      await expect(Math.abs(reading.getBoundingClientRect().top - before - 150)).toBeLessThan(2);
    }

    viewport.scrollTo({ top: 0, behavior: "instant" });
    await nextPaint();
    await expect(viewport.scrollTop).toBe(0);
    const oldest = row(historyBatch);
    const before = oldest.getBoundingClientRect().top;

    await userEvent.click(canvas.getByRole("button", { name: "Load earlier messages" }));
    await expect(row(historyBatch * 2)).toBeInTheDocument();
    await nextPaint();
    await expect(Math.abs(oldest.getBoundingClientRect().top - before)).toBeLessThan(2);
  },
};
