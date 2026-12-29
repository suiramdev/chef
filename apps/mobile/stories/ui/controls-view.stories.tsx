import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { SegmentedView, SegmentView, TabStripView, TabView } from "../../src/ui/controls-view";

const openFiles = fn();

const meta = {
  title: "UI/Tabs",
  component: TabStripView,
  args: {
    children: (
      <>
        <TabView label="Conversation" selected onPress={fn()} />
        <TabView label="Files" count={4} selected={false} onPress={openFiles} />
        <TabView label="Checks" selected={false} onPress={fn()} />
      </>
    ),
  },
} satisfies Meta<typeof TabStripView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Tabs: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: /Files/ }));
    await expect(openFiles).toHaveBeenCalled();
  },
};

export const Segments: Story = {
  render: () => (
    <SegmentedView>
      <SegmentView label="Write" selected onPress={fn()} />
      <SegmentView label="Preview" selected={false} onPress={fn()} />
    </SegmentedView>
  ),
};
