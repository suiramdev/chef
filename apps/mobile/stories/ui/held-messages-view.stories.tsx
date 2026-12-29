import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { HeldMessagesView, HeldMessageView } from "../../src/ui/held-messages-view";

const meta = {
  title: "UI/Held messages",
  component: HeldMessagesView,
  args: { count: 1, children: <HeldMessageView prompt="Also check the empty state" /> },
} satisfies Meta<typeof HeldMessagesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const One: Story = {};

export const Two: Story = {
  args: {
    count: 2,
    children: (
      <>
        <HeldMessageView prompt="Also check the empty state" />
        <HeldMessageView prompt="Then open a pull request with screenshots of every screen" />
      </>
    ),
  },
};
