import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { AvatarView, PictureAvatarView } from "../../src/ui/avatar-view";

const picture =
  "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 8 8%22%3E%3Crect width=%228%22 height=%228%22 fill=%22teal%22/%3E%3C/svg%3E";

const meta = {
  title: "UI/Avatar",
  component: AvatarView,
  args: { avatar: "chef", size: 72 },
} satisfies Meta<typeof AvatarView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Flat: Story = {};

export const Still: Story = { args: { still: picture } };

export const Picture: Story = { render: () => <PictureAvatarView picture={picture} size={72} /> };
