import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@chef/ui/components/attachment";
import { Avatar, AvatarFallback } from "@chef/ui/components/avatar";
import { Bubble, BubbleContent } from "@chef/ui/components/bubble";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
} from "@chef/ui/components/message";
import { IconPdf } from "@pixilui/icons/react/pdf";
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta = {
  title: "Primitives/Message",
  component: Message,
  args: { align: "start" },
  argTypes: { align: { control: "inline-radio", options: ["start", "end"] } },
  render: ({ align }) => (
    <div className="w-md">
      <Message align={align}>
        <MessageAvatar>
          <Avatar>
            <AvatarFallback>AL</AvatarFallback>
          </Avatar>
        </MessageAvatar>
        <MessageContent>
          <MessageHeader>Alex Lee · 9:41 AM</MessageHeader>
          <Bubble variant={align === "end" ? "default" : "muted"}>
            <BubbleContent>
              I've pushed the new onboarding copy. Could you check the second step?
            </BubbleContent>
          </Bubble>
          <MessageFooter>Read</MessageFooter>
        </MessageContent>
      </Message>
    </div>
  ),
} satisfies Meta<typeof Message>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Incoming: Story = {};

export const Outgoing: Story = { args: { align: "end" } };

export const Group: Story = {
  render: () => (
    <div className="flex w-md flex-col gap-6">
      <MessageGroup>
        <Message>
          <MessageAvatar>
            <Avatar>
              <AvatarFallback>SK</AvatarFallback>
            </Avatar>
          </MessageAvatar>
          <MessageContent>
            <MessageHeader>Sam Kim · 10:02 AM</MessageHeader>
            <Bubble variant="muted">
              <BubbleContent>Here is the contract draft.</BubbleContent>
            </Bubble>
            <Attachment>
              <AttachmentMedia>
                <IconPdf />
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>contract-draft.pdf</AttachmentTitle>
                <AttachmentDescription>PDF · 1.2 MB</AttachmentDescription>
              </AttachmentContent>
            </Attachment>
            <Bubble variant="muted">
              <BubbleContent>Let me know if the dates look right.</BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
      </MessageGroup>
      <MessageGroup>
        <Message align="end">
          <MessageContent>
            <Bubble align="end">
              <BubbleContent>Thanks! The dates match what we agreed on.</BubbleContent>
            </Bubble>
            <MessageFooter>Delivered · 10:05 AM</MessageFooter>
          </MessageContent>
        </Message>
      </MessageGroup>
    </div>
  ),
};

export const Ghost: Story = {
  render: () => (
    <div className="w-md">
      <Message>
        <MessageContent>
          <MessageHeader>Assistant</MessageHeader>
          <Bubble variant="ghost">
            <BubbleContent>
              The checklist has three open items: confirm the venue, send invitations, and book the
              catering. Everything else is done.
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    </div>
  ),
};
