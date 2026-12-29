import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { PluginServerNoticeView } from "../../../src/renderer/shared/plugins/PluginServerNoticeView";

const meta = {
  title: "Plug-ins/Server notice",
  component: PluginServerNoticeView,
  decorators: [
    (Story) => (
      <div className="w-lg">
        <Story />
      </div>
    ),
  ],
  args: {
    pluginName: "Usage analytics",
    serverName: "Studio",
    problem: "It isn’t installed there.",
    onCheck: fn(),
  },
} satisfies Meta<typeof PluginServerNoticeView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Missing: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Check again" }));
    await expect(args.onCheck).toHaveBeenCalledOnce();
  },
};

export const ThisComputer: Story = {
  args: { serverName: "this computer", problem: "Its server part is turned off." },
};
