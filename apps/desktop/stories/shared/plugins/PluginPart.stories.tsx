import { IconAi } from "@pixilui/icons/react/ai";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";

import { PluginPart, PluginPartIcon } from "../../../src/renderer/shared/plugins/PluginPart";

const meta = {
  title: "Plug-ins/Plug-in part",
  component: PluginPart,
  args: { onFailure: fn(), children: "Usage this week" },
} satisfies Meta<typeof PluginPart>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Part: Story = {};

export const DefaultIcon: Story = {
  render: () => <PluginPartIcon part={{ onFailure: fn() }} />,
};

export const OwnIcon: Story = {
  render: () => <PluginPartIcon part={{ icon: IconAi, onFailure: fn() }} />,
};
