import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { TabBarView, TabView } from "../../../src/screens/tabs/tab-bar-view";

const openAgents = fn();

const meta = {
  title: "Screens/Tab bar",
  component: TabBarView,
  args: {
    children: [
      <TabView key="missions" label="Missions" icon="chat" active onPress={fn()} />,
      <TabView
        key="contributions"
        label="Contributions"
        icon="pull-request"
        active={false}
        onPress={fn()}
      />,
      <TabView key="agents" label="Agents" icon="chef-hat" active={false} onPress={openAgents} />,
      <TabView key="more" label="More" icon="more" active={false} onPress={fn()} />,
    ],
  },
} satisfies Meta<typeof TabBarView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "Agents" }));
    await expect(openAgents).toHaveBeenCalled();
  },
};

export const WaitingForYou: Story = {
  args: {
    children: [
      <TabView
        key="missions"
        label="Missions"
        icon="chat"
        active={false}
        badge={3}
        onPress={fn()}
      />,
      <TabView key="agents" label="Agents" icon="chef-hat" active onPress={fn()} />,
    ],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("tab", { name: "Missions, 3 waiting for you" })).toBeVisible();
  },
};
