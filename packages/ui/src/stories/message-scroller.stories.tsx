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
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconPdf } from "@pixilui/icons/react/pdf";
import { IconSendTo } from "@pixilui/icons/react/send-to";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps, type ReactNode } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

const firstText = "Hi! Did you get a chance to look at the venue options?";
const lastText = "Perfect, I'll send the invitations this afternoon.";

function Day({ name, children }: { name: string; children: string }) {
  return (
    <MessageScrollerItem messageId={name}>
      <Marker variant="separator">
        <MarkerContent>{children}</MarkerContent>
      </Marker>
    </MessageScrollerItem>
  );
}

function Turn({
  name,
  mine = false,
  time,
  file,
  children,
}: {
  name: string;
  mine?: boolean;
  time: string;
  file?: ReactNode;
  children: string;
}) {
  return (
    <MessageScrollerItem messageId={name} scrollAnchor={mine}>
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
            <BubbleContent>{children}</BubbleContent>
          </Bubble>
          {file}
          <MessageFooter>{time}</MessageFooter>
        </MessageContent>
      </Message>
    </MessageScrollerItem>
  );
}

function History() {
  return (
    <>
      <Day name="day-1">Monday, September 14</Day>
      <Turn name="m1" time="9:12 AM">
        {firstText}
      </Turn>
      <Turn name="m2" mine time="9:15 AM">
        Yes, I shortlisted three.
      </Turn>
      <Turn
        name="m3"
        mine
        time="9:16 AM"
        file={
          <Attachment size="sm">
            <AttachmentMedia>
              <IconPdf />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle>venue-comparison.pdf</AttachmentTitle>
              <AttachmentDescription>PDF · 1.8 MB</AttachmentDescription>
            </AttachmentContent>
          </Attachment>
        }
      >
        Here&apos;s the comparison with prices and capacity.
      </Turn>
      <Turn name="m4" time="9:30 AM">
        The riverside one looks great. Does it have a projector?
      </Turn>
      <Turn name="m5" mine time="9:34 AM">
        It does, and the room seats up to forty people.
      </Turn>
      <Turn name="m6" time="9:41 AM">
        Let&apos;s book it for Thursday.
      </Turn>
      <Day name="day-2">Tuesday, September 15</Day>
      <Turn name="m7" mine time="8:58 AM">
        Booking confirmed for Thursday.
      </Turn>
      <Turn name="m8" time="9:05 AM">
        Great. What about lunch?
      </Turn>
      <Turn name="m9" mine time="9:07 AM">
        The venue offers catering. I asked for a vegetarian option too.
      </Turn>
      <Turn name="m10" time="9:20 AM">
        Can we start at ten instead of nine?
      </Turn>
      <Turn name="m11" mine time="9:24 AM">
        Sure, I updated the agenda.
      </Turn>
      <Turn name="m12" time="9:31 AM">
        Who is presenting the roadmap?
      </Turn>
      <Turn name="m13" mine time="9:33 AM">
        Jordan volunteered.
      </Turn>
      <Turn name="m14" time="9:40 AM">
        {lastText}
      </Turn>
    </>
  );
}

type ProviderProps = Pick<
  ComponentProps<typeof MessageScrollerProvider>,
  "autoScroll" | "defaultScrollPosition"
>;

function Thread({ autoScroll, defaultScrollPosition }: ProviderProps) {
  const [sent, setSent] = useState<string[]>([]);
  const [draft, setDraft] = useState("");

  return (
    <MessageScrollerProvider autoScroll={autoScroll} defaultScrollPosition={defaultScrollPosition}>
      <div className="flex h-120 w-lg flex-col gap-3 rounded-container border bg-card p-3">
        <MessageScroller className="min-h-0 flex-1">
          <MessageScrollerViewport aria-label="Thread">
            <MessageScrollerContent className="mx-2">
              <History />
              {sent.map((text, index) => (
                <Turn key={`sent-${index}`} name={`sent-${index}`} mine time="9:45 AM">
                  {text}
                </Turn>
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

            setSent((current) => [...current, text]);
            setDraft("");
          }}
        >
          <Input
            aria-label="Message"
            placeholder="Write a message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <WithTooltip label="Send">
            <Button type="submit" size="icon" aria-label="Send">
              <IconSendTo />
            </Button>
          </WithTooltip>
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
