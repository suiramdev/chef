import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { AvatarView } from "../../src/ui/avatar-view";
import { Icon } from "../../src/ui/icon";
import {
  MentionedAttachmentView,
  MentionedTextView,
  MentionPortraitView,
  MentionView,
} from "../../src/ui/mentioned-text-view";
import { Txt } from "../../src/ui/text";

const picture =
  "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 8 8%22%3E%3Crect width=%228%22 height=%228%22 fill=%22teal%22/%3E%3C/svg%3E";

const meta = {
  title: "UI/Mentioned text",
  component: MentionedTextView,
  args: { children: "Fix the scaling test" },
} satisfies Meta<typeof MentionedTextView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Plain: Story = {};

export const Mentions: Story = {
  args: {
    children: (
      <>
        Ask <MentionView label="Bug Fixer" media={<AvatarView avatar="chef" size={18} />} /> to fix{" "}
        <MentionView label="scale.ts" media={<Icon icon="file" size={17} />} /> with the{" "}
        <MentionView label="Web app testing" media={<Icon icon="ai" size={17} />} skill />
      </>
    ),
  },
};

export const Portrait: Story = {
  args: {
    children: (
      <>
        Hand it to <MentionView label="CEO" media={<MentionPortraitView picture={picture} />} />
      </>
    ),
  },
};

export const Attachment: Story = {
  args: {
    children: (
      <>
        Look at{" "}
        <MentionedAttachmentView>
          <Txt variant="label">screenshot.png</Txt>
        </MentionedAttachmentView>
      </>
    ),
  },
};
