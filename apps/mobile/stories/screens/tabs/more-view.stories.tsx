import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { ServerRowView } from "../../../src/screens/servers/index-view";
import { MoreView } from "../../../src/screens/tabs/more-view";

const meta = {
  title: "Screens/More",
  component: MoreView,
  args: {
    drafts: 3,
    archived: 28,
    onDrafts: fn(),
    onMarketplace: fn(),
    onAnalytics: fn(),
    onArchived: fn(),
    onAddServer: fn(),
    onSettings: fn(),
    children: (
      <ServerRowView
        name="Studio"
        linux={false}
        network="Home network"
        missions={12}
        state="connected"
        onPress={fn()}
      />
    ),
  },
} satisfies Meta<typeof MoreView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Marketplace" }));
    await expect(args.onMarketplace).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Settings" }));
    await expect(args.onSettings).toHaveBeenCalled();
  },
};

export const NothingYet: Story = { args: { drafts: 0, archived: 0, children: undefined } };
