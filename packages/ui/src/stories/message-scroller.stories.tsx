import { IconFilePdf } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFilePdf";
import { IconPaperPlaneTopRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPaperPlaneTopRight";
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@chef/ui/components/attachment";
import { Avatar, AvatarFallback } from "@chef/ui/components/avatar";
import { Bubble, BubbleContent } from "@chef/ui/components/bubble";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Marker, MarkerContent } from "@chef/ui/components/marker";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from "@chef/ui/components/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@chef/ui/components/message-scroller";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

type Entry =
  | { id: string; kind: "day"; label: string }
  | {
      id: string;
      kind: "message";
      from: "Alex" | "You";
      text: string;
      time: string;
      file?: { name: string; size: string };
    };

const firstText = "Hi! Did you get a chance to look at the venue options?";
const lastText = "Perfect, I'll send the invitations this afternoon.";

const history: Entry[] = [
  { id: "day-1", kind: "day", label: "Monday, September 14" },
  { id: "m1", kind: "message", from: "Alex", time: "9:12 AM", text: firstText },
  { id: "m2", kind: "message", from: "You", time: "9:15 AM", text: "Yes, I shortlisted three." },
  {
    id: "m3",
    kind: "message",
    from: "You",
    time: "9:16 AM",
    text: "Here's the comparison with prices and capacity.",
    file: { name: "venue-comparison.pdf", size: "PDF · 1.8 MB" },
  },
  {
    id: "m4",
    kind: "message",
    from: "Alex",
    time: "9:30 AM",
    text: "The riverside one looks great. Does it have a projector?",
  },
  {
    id: "m5",
    kind: "message",
    from: "You",
    time: "9:34 AM",
    text: "It does, and the room seats up to forty people.",
  },
  { id: "m6", kind: "message", from: "Alex", time: "9:41 AM", text: "Let's book it for Thursday." },
  { id: "day-2", kind: "day", label: "Tuesday, September 15" },
  {
    id: "m7",
    kind: "message",
    from: "You",
    time: "8:58 AM",
    text: "Booking confirmed for Thursday.",
  },
  { id: "m8", kind: "message", from: "Alex", time: "9:05 AM", text: "Great. What about lunch?" },
  {
    id: "m9",
    kind: "message",
    from: "You",
    time: "9:07 AM",
    text: "The venue offers catering. I asked for a vegetarian option too.",
  },
  {
    id: "m10",
    kind: "message",
    from: "Alex",
    time: "9:20 AM",
    text: "Can we start at ten instead of nine?",
  },
  { id: "m11", kind: "message", from: "You", time: "9:24 AM", text: "Sure, I updated the agenda." },
  {
    id: "m12",
    kind: "message",
    from: "Alex",
    time: "9:31 AM",
    text: "Who is presenting the roadmap?",
  },
  { id: "m13", kind: "message", from: "You", time: "9:33 AM", text: "Jordan volunteered." },
  { id: "m14", kind: "message", from: "Alex", time: "9:40 AM", text: lastText },
];

function ThreadEntry({ entry }: { entry: Entry }) {
  if (entry.kind === "day") {
    return (
      <Marker variant="separator">
        <MarkerContent>{entry.label}</MarkerContent>
      </Marker>
    );
  }

  const mine = entry.from === "You";

  return (
    <Message align={mine ? "end" : "start"}>
      {mine ? null : (
        <MessageAvatar>
          <Avatar size="sm">
            <AvatarFallback>AL</AvatarFallback>
          </Avatar>
        </MessageAvatar>
      )}
      <MessageContent>
        <MessageHeader>{mine ? "You" : "Alex Lee"}</MessageHeader>
        <Bubble variant={mine ? "default" : "muted"}>
          <BubbleContent>{entry.text}</BubbleContent>
        </Bubble>
        {entry.file ? (
          <Attachment size="sm">
            <AttachmentMedia>
              <IconFilePdf />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle>{entry.file.name}</AttachmentTitle>
              <AttachmentDescription>{entry.file.size}</AttachmentDescription>
            </AttachmentContent>
          </Attachment>
        ) : null}
        <MessageFooter>{entry.time}</MessageFooter>
      </MessageContent>
    </Message>
  );
}

type ProviderProps = Pick<
  ComponentProps<typeof MessageScrollerProvider>,
  "autoScroll" | "defaultScrollPosition"
>;

function Thread({ autoScroll, defaultScrollPosition }: ProviderProps) {
  const [entries, setEntries] = useState(history);
  const [draft, setDraft] = useState("");

  return (
    <MessageScrollerProvider autoScroll={autoScroll} defaultScrollPosition={defaultScrollPosition}>
      <div className="flex h-120 w-lg flex-col gap-3 rounded-xl border bg-card p-3">
        <MessageScroller className="min-h-0 flex-1">
          <MessageScrollerViewport aria-label="Thread">
            <MessageScrollerContent className="mx-2">
              {entries.map((entry) => (
                <MessageScrollerItem
                  key={entry.id}
                  messageId={entry.id}
                  scrollAnchor={entry.kind === "message" && entry.from === "You"}
                >
                  <ThreadEntry entry={entry} />
                </MessageScrollerItem>
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const text = draft.trim();

            if (!text) return;

            setEntries((current) => [
              ...current,
              { id: `sent-${current.length}`, kind: "message", from: "You", time: "9:45 AM", text },
            ]);

            setDraft("");
          }}
        >
          <Input
            aria-label="Message"
            placeholder="Write a message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button type="submit" size="icon" aria-label="Send">
            <IconPaperPlaneTopRight />
          </Button>
        </form>
      </div>
    </MessageScrollerProvider>
  );
}

function isInView(element: HTMLElement, viewport: HTMLElement) {
  const item = element.getBoundingClientRect();
  const frame = viewport.getBoundingClientRect();

  return item.top >= frame.top - 1 && item.bottom <= frame.bottom + 1;
}

const meta = {
  title: "Primitives/Message Scroller",
  component: MessageScrollerProvider,
  args: { autoScroll: false, defaultScrollPosition: "end" },
  argTypes: {
    autoScroll: { control: "boolean" },
    defaultScrollPosition: { control: "select", options: ["end", "start", "last-anchor"] },
    children: { control: false },
  },
  render: ({ autoScroll, defaultScrollPosition }) => (
    <Thread autoScroll={autoScroll} defaultScrollPosition={defaultScrollPosition} />
  ),
} satisfies Meta<typeof MessageScrollerProvider>;

export default meta;

type Story = StoryObj<typeof meta>;

export const JumpToLatest: Story = {
  play: async ({ canvas }) => {
    const viewport = await canvas.findByRole("region", { name: "Thread" });
    const log = within(viewport).getByRole("log");
    const first = within(log).getByText(firstText);
    const last = within(log).getByText(lastText);
    const jump = canvas.getByRole("button", { name: "Scroll to end" });

    await waitFor(() => expect(isInView(last, viewport)).toBe(true));
    await waitFor(() => expect(jump).not.toBeVisible());

    viewport.scrollTo({ top: 0 });
    await waitFor(() => expect(jump).toBeVisible());
    await expect(isInView(first, viewport)).toBe(true);
    await expect(isInView(last, viewport)).toBe(false);

    await userEvent.click(jump);
    await waitFor(() => expect(isInView(last, viewport)).toBe(true));
    await waitFor(() => expect(jump).not.toBeVisible());
  },
};

export const SendMessage: Story = {
  play: async ({ canvas }) => {
    const viewport = await canvas.findByRole("region", { name: "Thread" });
    const log = within(viewport).getByRole("log");
    const jump = canvas.getByRole("button", { name: "Scroll to end" });

    viewport.scrollTo({ top: 0 });
    await waitFor(() => expect(jump).toBeVisible());

    const input = canvas.getByRole("textbox", { name: "Message" });
    await userEvent.type(input, "Can we also invite the design team?{Enter}");
    await expect(input).toHaveValue("");

    const sent = await within(log).findByText("Can we also invite the design team?");
    await waitFor(() => expect(isInView(sent, viewport)).toBe(true));
  },
};

export const StartAtTop: Story = { args: { defaultScrollPosition: "start" } };
