import type { Meta, StoryObj } from "@storybook/react-vite";

import { PluginRootView } from "../../../src/renderer/shared/plugins/PluginRootView";

const meta = {
  title: "Plug-ins/Starting",
  component: PluginRootView,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof PluginRootView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Connecting: Story = {};
